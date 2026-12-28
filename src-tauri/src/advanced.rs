use crate::grpc::{describe_proto_fields, GrpcTiming, ProtoField};
use granc_core::client::{GrancClient, DynamicRequest, DynamicResponse};
use futures_util::StreamExt;
use keyring::Entry;
use oauth2::{
    basic::{BasicClient, BasicTokenType}, AuthUrl, AuthorizationCode, ClientId, ClientSecret, CsrfToken,
    PkceCodeChallenge, PkceCodeVerifier, RedirectUrl, Scope, TokenResponse, TokenUrl,
    RefreshToken, EndpointSet, EndpointNotSet,
};
use rhai::{Dynamic, Engine, Scope as RhaiScope};
use reqwest::{Client, Method};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    net::IpAddr,
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{AppHandle, Emitter};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{lookup_host, TcpListener},
    sync::Semaphore,
    task::JoinSet,
    time::Instant,
};
use url::Url;

// New Wirebench vault namespace. Reads transparently migrate credentials from ProtoPilot.
const VAULT_SERVICE: &str = "com.wirebench.desktop";
const LEGACY_VAULT_SERVICE: &str = "dev.protopilot.desktop";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReflectedMethod {
    pub name: String,
    pub full_name: String,
    pub input_type: String,
    pub output_type: String,
    pub client_streaming: bool,
    pub server_streaming: bool,
    pub input_fields: Vec<ProtoField>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReflectedService {
    pub name: String,
    pub methods: Vec<ReflectedMethod>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReflectionOutput {
    pub services: Vec<ReflectedService>,
}

#[tauri::command]
pub async fn grpc_reflect_discover(endpoint: String) -> Result<ReflectionOutput, String> {
    let endpoint = if let Some(rest) = endpoint.strip_prefix("grpc://") {
        format!("http://{rest}")
    } else if let Some(rest) = endpoint.strip_prefix("grpcs://") {
        format!("https://{rest}")
    } else if endpoint.contains("://") {
        endpoint
    } else {
        format!("http://{endpoint}")
    };
    let mut client = GrancClient::connect(&endpoint)
        .await
        .map_err(|e| format!("Could not connect to gRPC reflection endpoint: {e}"))?;
    let service_names = client.list_services().await
        .map_err(|e| format!("gRPC Server Reflection failed. Ensure reflection is enabled on the server: {e}"))?;

    let mut services = Vec::new();
    for service_name in service_names {
        let descriptor = client.get_descriptor_by_symbol(&service_name).await
            .map_err(|e| format!("Could not resolve service {service_name}: {e}"))?;
        let Some(service) = descriptor.service_descriptor() else { continue; };
        let methods = service.methods().map(|method| ReflectedMethod {
            name: method.name().to_string(),
            full_name: format!("{}/{}", service.full_name(), method.name()),
            input_type: method.input().full_name().to_string(),
            output_type: method.output().full_name().to_string(),
            client_streaming: method.is_client_streaming(),
            server_streaming: method.is_server_streaming(),
            input_fields: describe_proto_fields(&method.input(), 0, &mut Vec::new()),
        }).collect();
        services.push(ReflectedService { name: service.full_name().to_string(), methods });
    }
    Ok(ReflectionOutput { services })
}


#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReflectionCallInput {
    pub endpoint: String,
    pub service: String,
    pub method: String,
    pub body: Value,
    pub headers: Vec<(String, String)>,
    pub timeout_ms: Option<u64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReflectionCallOutput {
    pub body: Value,
    pub elapsed_ms: u128,
    pub grpc_status: String,
    pub streaming: bool,
    pub timing: GrpcTiming,
}

#[tauri::command]
pub async fn grpc_reflect_call(input: ReflectionCallInput) -> Result<ReflectionCallOutput, String> {
    let endpoint = if let Some(rest) = input.endpoint.strip_prefix("grpc://") {
        format!("http://{rest}")
    } else if let Some(rest) = input.endpoint.strip_prefix("grpcs://") {
        format!("https://{rest}")
    } else if input.endpoint.contains("://") {
        input.endpoint.clone()
    } else {
        format!("http://{}", input.endpoint)
    };
    let started = Instant::now();
    let parsed_endpoint = Url::parse(&endpoint).map_err(|e| format!("Invalid gRPC reflection endpoint: {e}"))?;
    let host = parsed_endpoint.host_str().ok_or("gRPC endpoint has no host")?.to_string();
    let port = parsed_endpoint.port().unwrap_or(50051);
    let dns_started = Instant::now();
    let dns_performed = host.parse::<IpAddr>().is_err();
    let resolved_addresses = if dns_performed {
        tokio::time::timeout(Duration::from_millis(input.timeout_ms.unwrap_or(30_000).clamp(250, 300_000)), lookup_host((host.as_str(), port))).await
            .ok().and_then(|result| result.ok()).map(|items| items.map(|item| item.to_string()).collect::<Vec<_>>()).unwrap_or_default()
    } else { Vec::new() };
    let dns_lookup_ms = if dns_performed { dns_started.elapsed().as_secs_f64() * 1000.0 } else { 0.0 };
    let connect_started = Instant::now();
    let mut client = GrancClient::connect(&endpoint).await
        .map_err(|e| format!("Could not connect to reflection-enabled gRPC server: {e}"))?;
    let connect_ms = connect_started.elapsed().as_secs_f64() * 1000.0;
    let rpc_started = Instant::now();
    let request = DynamicRequest {
        body: input.body,
        headers: input.headers,
        service: input.service,
        method: input.method,
    };
    let timeout = Duration::from_millis(input.timeout_ms.unwrap_or(30_000).clamp(250, 300_000));
    let response = tokio::time::timeout(timeout, client.dynamic(request)).await
        .map_err(|_| format!("gRPC reflection call timed out after {} ms", timeout.as_millis()))?
        .map_err(|e| format!("Dynamic gRPC reflection call failed: {e}"))?;
    let (body, streaming) = match response {
        DynamicResponse::Unary(Ok(value)) => (value, false),
        DynamicResponse::Unary(Err(status)) => return Err(format!("gRPC {}: {}", status.code(), status.message())),
        DynamicResponse::Streaming(mut stream) => {
            let mut values = Vec::new();
            loop {
                let next = tokio::time::timeout(timeout, stream.next()).await
                    .map_err(|_| format!("gRPC stream idle timeout after {} ms", timeout.as_millis()))?;
                match next {
                    Some(Ok(value)) => values.push(value),
                    Some(Err(status)) => return Err(format!("gRPC stream {}: {}", status.code(), status.message())),
                    None => break,
                }
            }
            (Value::Array(values), true)
        }
    };
    let rpc_ms = rpc_started.elapsed().as_secs_f64() * 1000.0;
    let total_ms = started.elapsed().as_secs_f64() * 1000.0;
    Ok(ReflectionCallOutput {
        body,
        elapsed_ms: total_ms.round() as u128,
        grpc_status: "OK".into(),
        streaming,
        timing: GrpcTiming {
            dns_lookup_ms,
            connect_ms,
            rpc_ms,
            total_ms,
            dns_performed,
            resolved_addresses,
            note: "DNS is measured as a preflight lookup; the reflection client performs its own resolver during channel establishment. Channel connect includes TCP and TLS negotiation. RPC round trip includes request transmission, server processing and response/stream consumption.".into(),
        },
    })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptInput {
    pub script: String,
    pub request: Value,
    pub response: Value,
    pub environment: Value,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptOutput {
    pub ok: bool,
    pub result: String,
    pub environment_updates: HashMap<String, Value>,
    pub error: Option<String>,
}

#[tauri::command]
pub fn run_test_script(input: ScriptInput) -> Result<ScriptOutput, String> {
    if input.script.len() > 256 * 1024 {
        return Err("Script is larger than the 256 KB safety limit.".into());
    }

    let updates: Arc<Mutex<HashMap<String, Value>>> = Arc::new(Mutex::new(HashMap::new()));
    let updates_for_fn = updates.clone();

    let mut engine = Engine::new();
    engine.set_max_operations(150_000);
    engine.set_max_call_levels(32);
    engine.set_max_string_size(1_000_000);
    engine.set_max_array_size(10_000);
    engine.set_max_map_size(10_000);
    engine.set_max_variables(2_000);
    engine.register_fn("set_env", move |key: String, value: Dynamic| {
        let json_value = rhai::serde::from_dynamic::<Value>(&value)
            .unwrap_or_else(|_| Value::String(value.to_string()));
        if let Ok(mut map) = updates_for_fn.lock() {
            map.insert(key, json_value);
        }
    });
    engine.register_fn("assert_eq", |actual: Dynamic, expected: Dynamic| -> Result<(), Box<rhai::EvalAltResult>> {
        let actual_json = rhai::serde::from_dynamic::<Value>(&actual)
            .unwrap_or_else(|_| Value::String(actual.to_string()));
        let expected_json = rhai::serde::from_dynamic::<Value>(&expected)
            .unwrap_or_else(|_| Value::String(expected.to_string()));
        if actual_json == expected_json { Ok(()) } else {
            Err(Box::new(rhai::EvalAltResult::ErrorRuntime(
                format!("assert_eq failed: {actual_json} != {expected_json}").into(),
                rhai::Position::NONE
            )))
        }
    });
    engine.register_fn("assert_true", |condition: bool| -> Result<(), Box<rhai::EvalAltResult>> {
        if condition { Ok(()) } else {
            Err(Box::new(rhai::EvalAltResult::ErrorRuntime(
                "assert_true failed".into(), rhai::Position::NONE
            )))
        }
    });
    engine.disable_symbol("import");
    engine.disable_symbol("eval");

    let mut scope = RhaiScope::new();
    scope.push_dynamic("request", rhai::serde::to_dynamic(&input.request).map_err(|e| e.to_string())?);
    scope.push_dynamic("response", rhai::serde::to_dynamic(&input.response).map_err(|e| e.to_string())?);
    scope.push_dynamic("env", rhai::serde::to_dynamic(&input.environment).map_err(|e| e.to_string())?);

    match engine.eval_with_scope::<Dynamic>(&mut scope, &input.script) {
        Ok(value) => {
            let updates = updates.lock().map_err(|_| "Script environment lock poisoned".to_string())?.clone();
            Ok(ScriptOutput {
                ok: true,
                result: if value.is_unit() { "Script passed".into() } else { value.to_string() },
                environment_updates: updates,
                error: None,
            })
        }
        Err(error) => {
            let updates = updates.lock().map(|m| m.clone()).unwrap_or_default();
            Ok(ScriptOutput {
                ok: false,
                result: String::new(),
                environment_updates: updates,
                error: Some(error.to_string()),
            })
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadTestInput {
    pub url: String,
    pub method: String,
    pub headers: Vec<(String, String)>,
    pub body: Option<String>,
    pub concurrency: usize,
    pub duration_ms: u64,
    pub timeout_ms: Option<u64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadTestOutput {
    pub total_requests: u64,
    pub successful_requests: u64,
    pub failed_requests: u64,
    pub requests_per_second: f64,
    pub average_latency_ms: f64,
    pub p50_latency_ms: f64,
    pub p90_latency_ms: f64,
    pub p95_latency_ms: f64,
    pub p99_latency_ms: f64,
    pub min_latency_ms: u64,
    pub max_latency_ms: u64,
    pub duration_ms: u64,
    pub status_codes: HashMap<u16, u64>,
}

#[tauri::command]
pub async fn run_load_test(input: LoadTestInput) -> Result<LoadTestOutput, String> {
    if input.url.trim().is_empty() { return Err("Load-test URL is required".into()); }
    let concurrency = input.concurrency.clamp(1, 100);
    let duration = input.duration_ms.clamp(1_000, 120_000);
    let method = Method::from_bytes(input.method.as_bytes()).map_err(|e| e.to_string())?;

    let mut headers = reqwest::header::HeaderMap::new();
    for (name, value) in input.headers {
        let key = reqwest::header::HeaderName::from_bytes(name.as_bytes()).map_err(|e| e.to_string())?;
        let value = reqwest::header::HeaderValue::from_str(&value).map_err(|e| e.to_string())?;
        headers.insert(key, value);
    }

    let client = Client::builder()
        .default_headers(headers)
        .timeout(Duration::from_millis(input.timeout_ms.unwrap_or(15_000).clamp(250, 60_000)))
        .pool_max_idle_per_host(concurrency)
        .build().map_err(|e| e.to_string())?;

    let deadline = Instant::now() + Duration::from_millis(duration);
    let start = Instant::now();
    let latencies = Arc::new(Mutex::new(Vec::<u64>::new()));
    let statuses = Arc::new(Mutex::new(HashMap::<u16, u64>::new()));
    let successes = Arc::new(std::sync::atomic::AtomicU64::new(0));
    let failures = Arc::new(std::sync::atomic::AtomicU64::new(0));
    let semaphore = Arc::new(Semaphore::new(concurrency));
    let mut tasks = JoinSet::new();

    for _ in 0..concurrency {
        let client = client.clone();
        let url = input.url.clone();
        let body = input.body.clone();
        let method = method.clone();
        let latencies = latencies.clone();
        let statuses = statuses.clone();
        let successes = successes.clone();
        let failures = failures.clone();
        let semaphore = semaphore.clone();
        let worker_deadline = deadline.clone();
        tasks.spawn(async move {
            loop {
                if Instant::now() >= worker_deadline { break; }
                let permit = match semaphore.clone().acquire_owned().await { Ok(p) => p, Err(_) => break };
                let request_started = Instant::now();
                let mut request = client.request(method.clone(), &url);
                if let Some(body) = body.as_ref() {
                    if !body.is_empty() { request = request.body(body.clone()); }
                }
                let result = request.send().await;
                let elapsed = request_started.elapsed().as_millis() as u64;
                if let Ok(mut values) = latencies.lock() {
                    // Keep the memory footprint bounded during high-RPS runs.
                    if values.len() < 100_000 { values.push(elapsed); }
                }
                match result {
                    Ok(response) => {
                        let status = response.status().as_u16();
                        if let Ok(mut map) = statuses.lock() { *map.entry(status).or_insert(0) += 1; }
                        if response.status().is_success() {
                            successes.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                        } else {
                            failures.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                        }
                        drop(response);
                    }
                    Err(_) => { failures.fetch_add(1, std::sync::atomic::Ordering::Relaxed); }
                }
                drop(permit);
            }
        });
    }
    while tasks.join_next().await.is_some() {}
    let elapsed_ms = start.elapsed().as_millis().max(1) as u64;
    let mut samples = latencies.lock().map_err(|_| "Latency lock poisoned".to_string())?.clone();
    samples.sort_unstable();
    let total = successes.load(std::sync::atomic::Ordering::Relaxed)
        + failures.load(std::sync::atomic::Ordering::Relaxed);
    let avg = if samples.is_empty() { 0.0 } else { samples.iter().map(|v| *v as u128).sum::<u128>() as f64 / samples.len() as f64 };
    let percentile = |p: f64| -> u64 {
        if samples.is_empty() { return 0; }
        let index = (((samples.len() - 1) as f64) * p).round() as usize;
        samples[index.min(samples.len() - 1)]
    };
    let status_codes = statuses.lock().map_err(|_| "Status lock poisoned".to_string())?.clone();

    Ok(LoadTestOutput {
        total_requests: total,
        successful_requests: successes.load(std::sync::atomic::Ordering::Relaxed),
        failed_requests: failures.load(std::sync::atomic::Ordering::Relaxed),
        requests_per_second: total as f64 * 1000.0 / elapsed_ms as f64,
        average_latency_ms: avg,
        p50_latency_ms: percentile(0.50) as f64,
        p90_latency_ms: percentile(0.90) as f64,
        p95_latency_ms: percentile(0.95) as f64,
        p99_latency_ms: percentile(0.99) as f64,
        min_latency_ms: samples.first().copied().unwrap_or(0),
        max_latency_ms: samples.last().copied().unwrap_or(0),
        duration_ms: elapsed_ms,
        status_codes,
    })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultInput {
    pub key: String,
    pub value: Option<String>,
}

#[tauri::command]
pub async fn vault_set(input: VaultInput) -> Result<(), String> {
    let key = validate_vault_key(&input.key)?;
    let value = input.value.ok_or("Secret value is required")?;
    let entry = Entry::new(VAULT_SERVICE, &key).map_err(|e| format!("Credential store error: {e}"))?;
    entry.set_password(&value).map_err(|e| format!("Could not save secret in OS credential store: {e}"))
}

fn vault_read_with_legacy_migration(key: &str) -> Result<String, String> {
    let current = Entry::new(VAULT_SERVICE, key).map_err(|e| e.to_string())?;
    match current.get_password() {
        Ok(value) => Ok(value),
        Err(current_error) => {
            let legacy = Entry::new(LEGACY_VAULT_SERVICE, key).map_err(|e| e.to_string())?;
            match legacy.get_password() {
                Ok(value) => {
                    // Best-effort migration: return the legacy value even if writing the new
                    // namespace fails, so renaming the product never locks users out of secrets.
                    let _ = current.set_password(&value);
                    Ok(value)
                }
                Err(legacy_error) => Err(format!(
                    "Secret '{key}' was not found in Wirebench or the previous ProtoPilot vault (new: {current_error}; legacy: {legacy_error})."
                )),
            }
        }
    }
}

#[tauri::command]
pub async fn vault_get(key: String) -> Result<String, String> {
    let key = validate_vault_key(&key)?;
    vault_read_with_legacy_migration(&key)
}

#[tauri::command]
pub async fn vault_delete(key: String) -> Result<(), String> {
    let key = validate_vault_key(&key)?;
    let current = Entry::new(VAULT_SERVICE, &key).map_err(|e| e.to_string())?;
    let legacy = Entry::new(LEGACY_VAULT_SERVICE, &key).map_err(|e| e.to_string())?;
    // Deleting an absent credential is treated as success; both namespaces are cleared.
    let _ = current.delete_credential();
    let _ = legacy.delete_credential();
    Ok(())
}

fn validate_vault_key(key: &str) -> Result<String, String> {
    let key = key.trim();
    if key.is_empty() || key.len() > 180 || key.chars().any(|c| matches!(c, '{' | '}' | '\n' | '\r')) {
        return Err("Secret key must be 1-180 characters and cannot contain braces or newlines.".into());
    }
    Ok(key.to_string())
}

#[tauri::command]
pub async fn vault_resolve_text(value: String) -> Result<String, String> {
    let mut output = String::with_capacity(value.len());
    let mut rest = value.as_str();
    while let Some(start) = rest.find("{{secret:") {
        output.push_str(&rest[..start]);
        let after = &rest[start + 9..];
        let Some(end) = after.find("}}") else {
            output.push_str(&rest[start..]);
            return Ok(output);
        };
        let key = validate_vault_key(&after[..end])?;
        let secret = vault_read_with_legacy_migration(&key)
            .map_err(|e| format!("Could not resolve secret '{key}': {e}"))?;
        output.push_str(&secret);
        rest = &after[end + 2..];
    }
    output.push_str(rest);
    Ok(output)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OAuthPrepareInput {
    pub authorization_url: String,
    pub client_id: String,
    pub redirect_uri: String,
    pub scopes: Vec<String>,
    pub extra_params: Option<Vec<(String, String)>>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OAuthPrepareOutput {
    pub authorization_url: String,
    pub state: String,
    pub pkce_verifier: String,
}

#[tauri::command]
pub async fn oauth_prepare_pkce(app: AppHandle, input: OAuthPrepareInput) -> Result<OAuthPrepareOutput, String> {
    let redirect_parsed = Url::parse(&input.redirect_uri).map_err(|e| format!("Invalid OAuth redirect URI: {e}"))?;
    let callback_host = redirect_parsed.host_str().ok_or("OAuth redirect URI must include a host")?.to_string();
    if redirect_parsed.scheme() != "http" || !matches!(callback_host.as_str(), "127.0.0.1" | "localhost") {
        return Err("For the built-in PKCE callback, use an http://127.0.0.1:<port>/<path> redirect URI.".into());
    }
    let callback_port = redirect_parsed.port().ok_or("OAuth localhost redirect URI must include an explicit port")?;
    let callback_path = redirect_parsed.path().to_string();
    let listener = TcpListener::bind((callback_host.as_str(), callback_port)).await
        .map_err(|e| format!("Could not start OAuth callback listener on {callback_host}:{callback_port}: {e}"))?;

    let auth_url = AuthUrl::new(input.authorization_url).map_err(|e| e.to_string())?;
    let redirect = RedirectUrl::new(input.redirect_uri).map_err(|e| e.to_string())?;
    let client = BasicClient::new(ClientId::new(input.client_id))
        .set_auth_uri(auth_url)
        .set_redirect_uri(redirect);
    let (challenge, verifier) = PkceCodeChallenge::new_random_sha256();
    let authorization_request = input.scopes.into_iter().fold(
        client.authorize_url(CsrfToken::new_random),
        |request, scope| request.add_scope(Scope::new(scope))
    );
    let (url, state) = authorization_request.set_pkce_challenge(challenge).url();
    let mut url = url;
    if let Some(params) = input.extra_params {
        let mut parsed = url::Url::parse(url.as_str()).map_err(|e| e.to_string())?;
        for (key, value) in params {
            if !matches!(key.as_str(), "response_type" | "client_id" | "redirect_uri" | "scope" | "state" | "code_challenge" | "code_challenge_method") {
                parsed.query_pairs_mut().append_pair(&key, &value);
            }
        }
        url = parsed;
    }
    let callback_app = app.clone();
    tauri::async_runtime::spawn(async move {
        let accepted = tokio::time::timeout(Duration::from_secs(300), listener.accept()).await;
        let Ok(Ok((mut stream, _))) = accepted else { return; };
        let mut buffer = vec![0u8; 8192];
        let count = match stream.read(&mut buffer).await { Ok(n) => n, Err(_) => return, };
        let request = String::from_utf8_lossy(&buffer[..count]);
        let request_target = request.lines().next()
            .and_then(|line| line.split_whitespace().nth(1))
            .unwrap_or("/");
        let callback_url = Url::parse(&format!("http://{callback_host}:{callback_port}{request_target}"));
        let (code, returned_state, error) = match callback_url {
            Ok(parsed) if parsed.path() == callback_path => (
                parsed.query_pairs().find(|(k,_)| k == "code").map(|(_,v)| v.to_string()),
                parsed.query_pairs().find(|(k,_)| k == "state").map(|(_,v)| v.to_string()),
                parsed.query_pairs().find(|(k,_)| k == "error").map(|(_,v)| v.to_string())
            ),
            _ => (None, None, Some("OAuth callback path did not match".into()))
        };
        let html = if error.is_some() {
            "<html><body><h2>Authorization failed</h2><p>You can return to Wirebench.</p></body></html>"
        } else {
            "<html><body><h2>Authorization received</h2><p>You can close this tab and return to Wirebench.</p></body></html>"
        };
        let response = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            html.len(), html
        );
        let _ = stream.write_all(response.as_bytes()).await;
        let _ = callback_app.emit("oauth-callback", json!({
            "code": code, "state": returned_state, "error": error
        }));
    });

    Ok(OAuthPrepareOutput {
        authorization_url: url.to_string(),
        state: state.secret().to_string(),
        pkce_verifier: verifier.secret().to_string(),
    })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OAuthExchangeInput {
    pub token_url: String,
    pub authorization_url: String,
    pub client_id: String,
    pub client_secret: Option<String>,
    pub redirect_uri: String,
    pub code: String,
    pub expected_state: String,
    pub returned_state: String,
    pub pkce_verifier: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OAuthClientCredentialsInput {
    pub token_url: String,
    pub authorization_url: Option<String>,
    pub client_id: String,
    pub client_secret: String,
    pub scopes: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OAuthRefreshInput {
    pub token_url: String,
    pub authorization_url: String,
    pub client_id: String,
    pub client_secret: Option<String>,
    pub refresh_token: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OAuthTokenOutput {
    pub access_token: String,
    pub token_type: String,
    pub expires_in: Option<u64>,
    pub refresh_token: Option<String>,
    pub scopes: Vec<String>,
}

type ConfiguredOAuthClient = BasicClient<EndpointSet, EndpointNotSet, EndpointNotSet, EndpointNotSet, EndpointSet>;

fn oauth_client(
    authorization_url: String,
    token_url: String,
    client_id: String,
    client_secret: Option<String>,
    redirect_uri: Option<String>,
) -> Result<ConfiguredOAuthClient, String> {
    let mut client = BasicClient::new(ClientId::new(client_id))
        .set_auth_uri(AuthUrl::new(authorization_url).map_err(|e| e.to_string())?)
        .set_token_uri(TokenUrl::new(token_url).map_err(|e| e.to_string())?);
    if let Some(secret) = client_secret.filter(|s| !s.is_empty()) {
        client = client.set_client_secret(ClientSecret::new(secret));
    }
    if let Some(uri) = redirect_uri {
        client = client.set_redirect_uri(RedirectUrl::new(uri).map_err(|e| e.to_string())?);
    }
    Ok(client)
}

fn token_output<T>(token: T) -> OAuthTokenOutput
where
    T: TokenResponse<TokenType = BasicTokenType>,
{
    OAuthTokenOutput {
        access_token: token.access_token().secret().to_string(),
        token_type: token.token_type().as_ref().to_string(),
        expires_in: token.expires_in().map(|d| d.as_secs()),
        refresh_token: token.refresh_token().map(|v| v.secret().to_string()),
        scopes: token.scopes().map(|v| v.iter().map(|s| s.to_string()).collect()).unwrap_or_default(),
    }
}

#[tauri::command]
pub async fn oauth_exchange_code(input: OAuthExchangeInput) -> Result<OAuthTokenOutput, String> {
    if input.expected_state.is_empty() || input.expected_state != input.returned_state {
        return Err("OAuth state validation failed. The returned state does not match the authorization request.".into());
    }
    let client = oauth_client(
        input.authorization_url, input.token_url, input.client_id, input.client_secret, Some(input.redirect_uri)
    )?;
    let http = Client::builder().redirect(reqwest::redirect::Policy::none()).build().map_err(|e| e.to_string())?;
    let token = client.exchange_code(AuthorizationCode::new(input.code))
        .set_pkce_verifier(PkceCodeVerifier::new(input.pkce_verifier))
        .request_async(&http).await.map_err(|e| format!("OAuth token exchange failed: {e}"))?;
    Ok(token_output(token))
}

#[tauri::command]
pub async fn oauth_client_credentials(input: OAuthClientCredentialsInput) -> Result<OAuthTokenOutput, String> {
    let auth_url = input.authorization_url.unwrap_or_else(|| "https://localhost/".to_string());
    let client = oauth_client(auth_url, input.token_url, input.client_id, Some(input.client_secret), None)?;
    let http = Client::builder().redirect(reqwest::redirect::Policy::none()).build().map_err(|e| e.to_string())?;
    let token_request = input.scopes.into_iter().fold(
        client.exchange_client_credentials(),
        |request, scope| request.add_scope(Scope::new(scope))
    );
    let token = token_request.request_async(&http).await
        .map_err(|e| format!("OAuth client-credentials exchange failed: {e}"))?;
    Ok(token_output(token))
}

#[tauri::command]
pub async fn oauth_refresh(input: OAuthRefreshInput) -> Result<OAuthTokenOutput, String> {
    let client = oauth_client(input.authorization_url, input.token_url, input.client_id, input.client_secret, None)?;
    let http = Client::builder().redirect(reqwest::redirect::Policy::none()).build().map_err(|e| e.to_string())?;
    let token = client.exchange_refresh_token(&RefreshToken::new(input.refresh_token))
        .request_async(&http).await.map_err(|e| format!("OAuth refresh failed: {e}"))?;
    Ok(token_output(token))
}
