use reqwest::{
    header::{HeaderMap, HeaderName, HeaderValue},
    multipart::{Form, Part},
    Client, Method,
};
use serde::{Deserialize, Serialize};
use std::{net::IpAddr, time::Instant};
use tokio::net::lookup_host;
use url::Url;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpInput {
    pub method: String,
    pub url: String,
    pub headers: Vec<(String, String)>,
    pub body: Option<String>,
    pub body_mode: Option<String>,
    pub multipart_fields: Option<Vec<MultipartFieldInput>>,
    pub timeout_ms: Option<u64>,
    pub insecure_tls: Option<bool>,
    pub client_cert_pem: Option<String>,
    pub client_key_pem: Option<String>,
    pub root_ca_pem: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MultipartFieldInput {
    pub name: String,
    pub kind: String,
    pub value: Option<String>,
    pub file_path: Option<String>,
    pub file_name: Option<String>,
    pub content_type: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpOutput {
    pub status: u16,
    pub status_text: String,
    pub elapsed_ms: u128,
    pub size_bytes: usize,
    pub headers: Vec<(String, String)>,
    pub body: String,
    pub final_url: String,
    pub timing: HttpTiming,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpTiming {
    pub dns_lookup_ms: f64,
    pub request_to_headers_ms: f64,
    pub download_ms: f64,
    pub total_ms: f64,
    pub dns_performed: bool,
    pub resolved_addresses: Vec<String>,
    pub connection_phase_note: String,
}

#[tauri::command]
pub async fn send_http(input: HttpInput) -> Result<HttpOutput, String> {
    let method = Method::from_bytes(input.method.as_bytes())
        .map_err(|e| format!("Invalid HTTP method: {e}"))?;

    let mut headers = HeaderMap::new();
    let body_mode = input.body_mode.as_deref().unwrap_or("raw");
    for (name, value) in input.headers.iter() {
        if name.trim().is_empty() { continue; }
        if name.eq_ignore_ascii_case("content-length")
            || name.eq_ignore_ascii_case("transfer-encoding")
            || (matches!(body_mode, "multipart" | "urlencoded") && name.eq_ignore_ascii_case("content-type"))
        {
            // Reqwest owns HTTP message framing so stale imported Content-Length or
            // Transfer-Encoding headers cannot truncate or suppress a request body.
            // Multipart also owns Content-Type because it must include its generated boundary.
            continue;
        }
        let key = HeaderName::from_bytes(name.trim().as_bytes())
            .map_err(|e| format!("Invalid header name '{name}': {e}"))?;
        let val = HeaderValue::from_str(value)
            .map_err(|e| format!("Invalid value for header '{name}': {e}"))?;
        headers.insert(key, val);
    }

    let parsed_url = Url::parse(&input.url).map_err(|e| format!("Invalid URL: {e}"))?;
    let host = parsed_url.host_str().ok_or("URL does not contain a host")?.to_string();
    let port = parsed_url.port_or_known_default().ok_or("URL scheme has no default port")?;
    let total_started = Instant::now();
    let dns_started = Instant::now();
    let is_ip = host.parse::<IpAddr>().is_ok();
    let mut resolved = Vec::new();
    let mut dns_lookup_ms = 0.0;
    let mut dns_performed = false;
    if !is_ip {
        dns_performed = true;
        match tokio::time::timeout(
            std::time::Duration::from_millis(input.timeout_ms.unwrap_or(30_000).clamp(250, 300_000)),
            lookup_host((host.as_str(), port)),
        ).await {
            Ok(Ok(addresses)) => {
                resolved = addresses.collect::<Vec<_>>();
                dns_lookup_ms = dns_started.elapsed().as_secs_f64() * 1000.0;
            }
            Ok(Err(_)) | Err(_) => {
                // Preserve Reqwest's normal resolver/proxy behavior if the diagnostic lookup
                // cannot resolve independently. The transport will report the authoritative error.
                dns_lookup_ms = dns_started.elapsed().as_secs_f64() * 1000.0;
            }
        }
    }
    let resolved_addresses = resolved.iter().map(ToString::to_string).collect::<Vec<_>>();

    let mut builder = Client::builder()
        .default_headers(headers)
        .timeout(std::time::Duration::from_millis(input.timeout_ms.unwrap_or(30_000)))
        .redirect(reqwest::redirect::Policy::limited(10))
        .pool_idle_timeout(std::time::Duration::from_secs(90))
        .pool_max_idle_per_host(8);

    if !resolved.is_empty() {
        builder = builder.resolve_to_addrs(&host, &resolved);
    }

    if input.insecure_tls.unwrap_or(false) {
        builder = builder.danger_accept_invalid_certs(true);
    }

    if let Some(ca_pem) = input.root_ca_pem.as_ref().filter(|v| !v.trim().is_empty()) {
        let certificate = reqwest::Certificate::from_pem(ca_pem.as_bytes())
            .map_err(|e| format!("Invalid root CA certificate: {e}"))?;
        builder = builder.add_root_certificate(certificate);
    }

    match (
        input.client_cert_pem.as_ref().filter(|v| !v.trim().is_empty()),
        input.client_key_pem.as_ref().filter(|v| !v.trim().is_empty()),
    ) {
        (Some(cert), Some(key)) => {
            let identity_pem = format!("{}\n{}", cert, key);
            let identity = reqwest::Identity::from_pem(identity_pem.as_bytes())
                .map_err(|e| format!("Invalid mTLS client certificate/key pair: {e}"))?;
            builder = builder.identity(identity);
        }
        (None, None) => {}
        _ => return Err("Both client certificate and private key are required for mTLS.".into()),
    }

    let client = builder.build().map_err(|e| format!("HTTP client error: {e}"))?;
    let mut request = client.request(method, &input.url);

    match body_mode {
        "none" => {}
        "multipart" => {
            let mut form = Form::new();
            for (index, field) in input.multipart_fields.unwrap_or_default().into_iter().enumerate() {
                if field.name.trim().is_empty() {
                    continue;
                }
                match field.kind.as_str() {
                    "text" => {
                        form = form.text(field.name, field.value.unwrap_or_default());
                    }
                    "file" => {
                        let path = field.file_path.as_deref()
                            .filter(|value| !value.trim().is_empty())
                            .ok_or_else(|| format!("Multipart file field '{}' (row {}) has no selected file.", field.name, index + 1))?;
                        let metadata = tokio::fs::metadata(path).await
                            .map_err(|error| format!("Could not inspect multipart file '{}': {error}", path))?;
                        let file = tokio::fs::File::open(path).await
                            .map_err(|error| format!("Could not open multipart file '{}': {error}", path))?;
                        let stream = tokio_util::io::ReaderStream::new(file);
                        let request_body = reqwest::Body::wrap_stream(stream);
                        let file_name = field.file_name
                            .filter(|value| !value.trim().is_empty())
                            .or_else(|| std::path::Path::new(path).file_name().map(|value| value.to_string_lossy().into_owned()))
                            .unwrap_or_else(|| "upload.bin".to_string());
                        let mut part = Part::stream_with_length(request_body, metadata.len()).file_name(file_name);
                        let content_type = field.content_type
                            .filter(|value| !value.trim().is_empty())
                            .unwrap_or_else(|| mime_guess::from_path(path).first_or_octet_stream().to_string());
                        part = part.mime_str(&content_type)
                            .map_err(|error| format!("Invalid MIME type for multipart field '{}': {error}", field.name))?;
                        form = form.part(field.name, part);
                    }
                    other => return Err(format!("Unsupported multipart field kind '{other}'.")),
                }
            }
            request = request.multipart(form);
        }
        "urlencoded" => {
            let mut serializer = url::form_urlencoded::Serializer::new(String::new());
            for field in input.multipart_fields.unwrap_or_default() {
                if field.name.trim().is_empty() || field.kind != "text" {
                    continue;
                }
                serializer.append_pair(&field.name, field.value.as_deref().unwrap_or(""));
            }
            let encoded = serializer.finish();
            request = request
                .header("content-type", "application/x-www-form-urlencoded; charset=utf-8")
                .body(encoded);
        }
        "raw" | "" => {
            if let Some(body) = input.body.as_ref().filter(|value| !value.is_empty()) {
                request = request.body(body.clone());
            }
        }
        other => return Err(format!("Unsupported HTTP body mode '{other}'.")),
    }

    let request_started = Instant::now();
    let response = request.send().await.map_err(|e| {
        if e.is_timeout() { format!("Request timed out: {e}") }
        else if e.is_connect() { format!("Connection failed: {e}") }
        else { format!("Request failed: {e}") }
    })?;

    let request_to_headers_ms = request_started.elapsed().as_secs_f64() * 1000.0;
    let status = response.status();
    let final_url = response.url().to_string();
    let response_headers = response.headers().iter()
        .map(|(k, v)| (k.to_string(), v.to_str().unwrap_or("<binary>").to_string()))
        .collect::<Vec<_>>();

    let download_started = Instant::now();
    let bytes = response.bytes().await.map_err(|e| format!("Failed reading response: {e}"))?;
    let download_ms = download_started.elapsed().as_secs_f64() * 1000.0;
    let size_bytes = bytes.len();
    let body = String::from_utf8_lossy(&bytes).to_string();
    let total_ms = total_started.elapsed().as_secs_f64() * 1000.0;

    Ok(HttpOutput {
        status: status.as_u16(),
        status_text: status.canonical_reason().unwrap_or("Unknown").to_string(),
        elapsed_ms: total_ms.round() as u128,
        size_bytes,
        headers: response_headers,
        body,
        final_url,
        timing: HttpTiming {
            dns_lookup_ms,
            request_to_headers_ms,
            download_ms,
            total_ms,
            dns_performed,
            resolved_addresses,
            connection_phase_note: "DNS is a preflight lookup for the initial hostname. Request to response headers includes connection establishment, TLS negotiation, request upload, redirects and server time-to-first-byte. Reqwest does not expose TCP, TLS and TTFB as separate phases; response download is measured separately.".into(),
        },
    })
}
