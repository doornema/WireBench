use std::{net::IpAddr, time::{Duration, Instant}};
use serde::{Deserialize, Serialize};
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio::{net::{lookup_host, TcpStream, UdpSocket}, time::timeout};
use url::Url;
use reqwest::{header::{HeaderMap, HeaderName, HeaderValue}, Client, Method};
use rumqttc::{AsyncClient, Event, MqttOptions, Packet, Transport};
use rumqttc::v5 as mqtt5;
use tonic::transport::{Channel, ClientTlsConfig, Endpoint};
use tokio_tungstenite::connect_async;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionTestInput {
    pub endpoint: String,
    pub protocol: String,
    pub tls: Option<bool>,
    pub mqtt_version: Option<String>,
    pub mqtt_transport: Option<String>,
    pub username: Option<String>,
    pub password: Option<String>,
    pub subprotocol: Option<String>,
    pub headers: Option<Vec<(String, String)>>,
    pub timeout_ms: Option<u64>,
    pub insecure_tls: Option<bool>,
    pub root_ca_pem: Option<String>,
    pub client_cert_pem: Option<String>,
    pub client_key_pem: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionTestOutput {
    pub status: String,
    pub reachable: Option<bool>,
    pub protocol_supported: Option<bool>,
    pub message: String,
    pub host: String,
    pub port: u16,
    pub dns_ms: f64,
    pub connect_ms: f64,
    pub handshake_ms: f64,
    pub total_ms: f64,
    pub resolved_addresses: Vec<String>,
    pub http_status: Option<u16>,
}

fn endpoint_url(input: &ConnectionTestInput) -> Result<Url, String> {
    let raw = input.endpoint.trim();
    if raw.is_empty() { return Err("Endpoint is empty".into()); }
    let protocol = input.protocol.to_ascii_lowercase();
    let tls = input.tls.unwrap_or(false);
    let normalized = if raw.contains("://") {
        raw.to_string()
    } else {
        let has_tls_material = input.root_ca_pem.as_ref().map(|v| !v.trim().is_empty()).unwrap_or(false)
            || input.client_cert_pem.as_ref().map(|v| !v.trim().is_empty()).unwrap_or(false)
            || input.client_key_pem.as_ref().map(|v| !v.trim().is_empty()).unwrap_or(false);
        let tls = tls || (protocol != "mqtt" && has_tls_material);
        let scheme = match protocol.as_str() {
            "grpc" => if tls { "https" } else { "http" },
            "mqtt" => match input.mqtt_transport.as_deref() { Some("tls") => "mqtts", Some("ws") => "ws", Some("wss") => "wss", _ => if tls { "mqtts" } else { "mqtt" } },
            "websocket" => if tls { "wss" } else { "ws" },
            "tcp" => if tls { "tls" } else { "tcp" },
            "udp" => "udp",
            _ => if tls { "https" } else { "http" },
        };
        format!("{scheme}://{raw}")
    };
    Url::parse(&normalized).map_err(|e| format!("Invalid endpoint: {e}"))
}

fn endpoint_parts(input: &ConnectionTestInput, url: &Url) -> Result<(String, u16, bool), String> {
    let host = url.host_str().ok_or("Endpoint has no hostname")?.to_string();
    let protocol = input.protocol.to_ascii_lowercase();
    let tls_material = matches!(protocol.as_str(), "grpc" | "tcp") && (input.root_ca_pem.as_ref().map(|v| !v.trim().is_empty()).unwrap_or(false)
        || input.client_cert_pem.as_ref().map(|v| !v.trim().is_empty()).unwrap_or(false)
        || input.client_key_pem.as_ref().map(|v| !v.trim().is_empty()).unwrap_or(false));
    let effective_mqtt_transport = match url.scheme() {
        "mqtts" | "tls" | "ssl" => Some("tls"),
        "ws" => Some("ws"),
        "wss" => Some("wss"),
        _ => input.mqtt_transport.as_deref(),
    };
    let mqtt_tls = matches!(effective_mqtt_transport, Some("tls") | Some("wss"));
    let tls = input.tls.unwrap_or(false) || tls_material || mqtt_tls || matches!(url.scheme(), "https" | "grpcs" | "mqtts" | "wss" | "tls" | "ssl");
    let default_port = match protocol.as_str() {
        "grpc" => 50051,
        "mqtt" => match effective_mqtt_transport { Some("ws") => 80, Some("wss") => 443, Some("tls") => 8883, _ => 1883 },
        "websocket" => if tls { 443 } else { 80 },
        "tcp" => 9000,
        "udp" => 9001,
        _ => if tls { 443 } else { 80 },
    };
    Ok((host, url.port().unwrap_or(default_port), tls))
}

async fn connect_tcp_socket(
    host: &str,
    port: u16,
    addresses: &[std::net::SocketAddr],
) -> Result<TcpStream, String> {
    let mut last_error = None;
    for address in addresses {
        match TcpStream::connect(*address).await {
            Ok(stream) => return Ok(stream),
            Err(error) => last_error = Some(error.to_string()),
        }
    }
    TcpStream::connect((host, port)).await
        .map_err(|error| last_error.map(|previous| format!("{previous}; fallback: {error}")).unwrap_or_else(|| error.to_string()))
}

fn output(
    status: &str, reachable: Option<bool>, supported: Option<bool>, message: String,
    host: String, port: u16, dns_ms: f64, connect_ms: f64, handshake_ms: f64,
    total_ms: f64, addresses: Vec<String>, http_status: Option<u16>,
) -> ConnectionTestOutput {
    ConnectionTestOutput { status: status.into(), reachable, protocol_supported: supported, message, host, port, dns_ms, connect_ms, handshake_ms, total_ms, resolved_addresses: addresses, http_status }
}

#[tauri::command]
pub async fn test_connection(input: ConnectionTestInput) -> Result<ConnectionTestOutput, String> {
    let started = Instant::now();
    let url = endpoint_url(&input)?;
    let (host, port, tls) = endpoint_parts(&input, &url)?;
    let timeout_duration = Duration::from_millis(input.timeout_ms.unwrap_or(5_000).clamp(500, 20_000));

    let dns_started = Instant::now();
    let is_ip = host.parse::<IpAddr>().is_ok();
    let addresses = if is_ip {
        Vec::new()
    } else {
        // Pass an owned hostname to the resolver. The DNS future must not borrow `host`,
        // because the error paths below move `host` into the connection-test result.
        match timeout(timeout_duration, lookup_host((host.clone(), port))).await {
            Ok(Ok(items)) => items.collect::<Vec<_>>(),
            Ok(Err(error)) => return Ok(output("failed", Some(false), Some(false), format!("DNS lookup failed: {error}"), host, port, dns_started.elapsed().as_secs_f64()*1000.0, 0.0, 0.0, started.elapsed().as_secs_f64()*1000.0, Vec::new(), None)),
            Err(_) => return Ok(output("failed", Some(false), Some(false), "DNS lookup timed out".into(), host, port, dns_started.elapsed().as_secs_f64()*1000.0, 0.0, 0.0, started.elapsed().as_secs_f64()*1000.0, Vec::new(), None)),
        }
    };
    let dns_ms = if is_ip { 0.0 } else { dns_started.elapsed().as_secs_f64()*1000.0 };
    let address_strings = addresses.iter().map(ToString::to_string).collect::<Vec<_>>();

    let protocol = input.protocol.to_ascii_lowercase();
    match protocol.as_str() {
        "rest" | "graphql" | "soap" | "sse" => {
            let mut probe_headers = HeaderMap::new();
            for (name, value) in input.headers.as_deref().unwrap_or_default() {
                let key = HeaderName::from_bytes(name.trim().as_bytes()).map_err(|e| format!("Invalid probe header name '{name}': {e}"))?;
                let value = HeaderValue::from_str(value).map_err(|e| format!("Invalid probe header value for '{name}': {e}"))?;
                probe_headers.insert(key, value);
            }
            let mut client_builder = Client::builder().default_headers(probe_headers).timeout(timeout_duration).redirect(reqwest::redirect::Policy::limited(5));
            if input.insecure_tls.unwrap_or(false) { client_builder = client_builder.danger_accept_invalid_certs(true); }
            if let Some(ca) = input.root_ca_pem.as_ref().filter(|value| !value.trim().is_empty()) {
                let certificate = reqwest::Certificate::from_pem(ca.as_bytes()).map_err(|e| format!("Invalid probe Root CA: {e}"))?;
                client_builder = client_builder.add_root_certificate(certificate);
            }
            match (input.client_cert_pem.as_ref().filter(|v| !v.trim().is_empty()), input.client_key_pem.as_ref().filter(|v| !v.trim().is_empty())) {
                (Some(cert), Some(key)) => {
                    let identity_pem = format!("{}\n{}", cert, key);
                    let identity = reqwest::Identity::from_pem(identity_pem.as_bytes()).map_err(|e| format!("Invalid probe mTLS identity: {e}"))?;
                    client_builder = client_builder.identity(identity);
                }
                (None, None) => {}
                _ => return Err("Both client certificate and private key are required for mTLS connection testing.".into()),
            }
            if !addresses.is_empty() { client_builder = client_builder.resolve_to_addrs(&host, &addresses); }
            let client = client_builder.build().map_err(|e| format!("HTTP probe client error: {e}"))?;
            let probe_url = url.to_string();
            let method = if protocol == "sse" { Method::GET } else if protocol == "graphql" { Method::POST } else { Method::HEAD };
            let probe_request = if protocol == "graphql" {
                client.post(&probe_url).json(&serde_json::json!({ "query": "{ __typename }" }))
            } else {
                client.request(method.clone(), &probe_url)
            };
            let connect_started = Instant::now();
            let response = match timeout(timeout_duration, probe_request.send()).await {
                Ok(Ok(response)) => response,
                Ok(Err(_error)) if method == Method::HEAD => {
                    match timeout(timeout_duration, client.get(&probe_url).send()).await {
                        Ok(Ok(response)) => response,
                        Ok(Err(fallback)) => return Ok(output("failed", Some(false), Some(false), format!("HTTP probe failed: {fallback}"), host, port, dns_ms, connect_started.elapsed().as_secs_f64()*1000.0, 0.0, started.elapsed().as_secs_f64()*1000.0, address_strings, None)),
                        Err(_) => return Ok(output("failed", Some(false), Some(false), "HTTP probe timed out".into(), host, port, dns_ms, connect_started.elapsed().as_secs_f64()*1000.0, 0.0, started.elapsed().as_secs_f64()*1000.0, address_strings, None)),
                    }
                }
                Ok(Err(error)) => return Ok(output("failed", Some(false), Some(false), format!("HTTP probe failed: {error}"), host, port, dns_ms, connect_started.elapsed().as_secs_f64()*1000.0, 0.0, started.elapsed().as_secs_f64()*1000.0, address_strings, None)),
                Err(_) => return Ok(output("failed", Some(false), Some(false), "HTTP probe timed out".into(), host, port, dns_ms, connect_started.elapsed().as_secs_f64()*1000.0, 0.0, started.elapsed().as_secs_f64()*1000.0, address_strings, None)),
            };
            let status_code = response.status().as_u16();
            let content_type = response.headers().get(reqwest::header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("").to_ascii_lowercase();
            let supported = match protocol.as_str() {
                "sse" => Some(content_type.contains("text/event-stream")),
                "graphql" => Some(content_type.contains("json") || status_code == 400),
                "soap" => if content_type.contains("xml") { Some(true) } else { None },
                _ => Some(true),
            };
            // Do not download response bodies for a connection probe (especially SSE streams).
            let message = if protocol == "sse" {
                if supported == Some(true) { "HTTP connection succeeded; server advertises text/event-stream.".to_string() }
                else { format!("HTTP endpoint responded with {status_code}, but did not advertise text/event-stream.") }
            } else if protocol == "graphql" {
                if supported == Some(true) { format!("HTTP endpoint responded with {status_code}; response is consistent with a GraphQL endpoint.") }
                else { format!("HTTP endpoint responded with {status_code}; GraphQL support was not confirmed.") }
            } else if protocol == "soap" {
                if supported == Some(true) { format!("HTTP endpoint responded with {status_code} and an XML content type; SOAP characteristics were detected.") }
                else { format!("HTTP endpoint responded with {status_code}; SOAP support could not be confirmed by the safe HEAD probe.") }
            } else { format!("HTTP endpoint responded with {status_code}.") };
            // Drop immediately without reading an SSE stream body.
            drop(response);
            Ok(output(if supported == Some(false) { "unverified" } else { "connected" }, Some(true), supported, message, host, port, dns_ms, connect_started.elapsed().as_secs_f64()*1000.0, 0.0, started.elapsed().as_secs_f64()*1000.0, address_strings, Some(status_code)))
        }
        "websocket" => {
            let connect_started = Instant::now();
            let mut ws_url = url.clone();
            if matches!(ws_url.scheme(), "http" | "https") {
                ws_url.set_scheme(if tls { "wss" } else { "ws" }).map_err(|_| "Could not convert endpoint to WebSocket URL")?;
            }
            let ws_url = ws_url.to_string();
            let mut request = ws_url.as_str().into_client_request().map_err(|e| format!("Invalid WebSocket probe URL: {e}"))?;
            for (name, value) in input.headers.as_deref().unwrap_or_default() {
                let key = http::header::HeaderName::from_bytes(name.trim().as_bytes()).map_err(|e| format!("Invalid WebSocket probe header name '{name}': {e}"))?;
                let value = http::HeaderValue::from_str(value).map_err(|e| format!("Invalid WebSocket probe header value for '{name}': {e}"))?;
                request.headers_mut().insert(key, value);
            }
            if let Some(subprotocol) = input.subprotocol.as_ref().filter(|value| !value.trim().is_empty()) {
                request.headers_mut().insert("sec-websocket-protocol", http::HeaderValue::from_str(subprotocol).map_err(|e| format!("Invalid WebSocket subprotocol: {e}"))?);
            }
            match timeout(timeout_duration, connect_async(request)).await {
                Ok(Ok((mut socket, response))) => {
                    let handshake_ms = connect_started.elapsed().as_secs_f64()*1000.0;
                    let code = response.status().as_u16();
                    let _ = socket.close(None).await;
                    Ok(output("connected", Some(true), Some(true), format!("WebSocket upgrade succeeded ({code})."), host, port, dns_ms, 0.0, handshake_ms, started.elapsed().as_secs_f64()*1000.0, address_strings, Some(code)))
                }
                Ok(Err(error)) => Ok(output("failed", Some(false), Some(false), format!("WebSocket handshake failed: {error}"), host, port, dns_ms, 0.0, connect_started.elapsed().as_secs_f64()*1000.0, started.elapsed().as_secs_f64()*1000.0, address_strings, None)),
                Err(_) => Ok(output("failed", Some(false), Some(false), "WebSocket handshake timed out".into(), host, port, dns_ms, 0.0, connect_started.elapsed().as_secs_f64()*1000.0, started.elapsed().as_secs_f64()*1000.0, address_strings, None)),
            }
        }
        "grpc" => {
            let connect_started = Instant::now();
            let scheme = if tls { "https" } else { "http" };
            let endpoint_host = if host.contains(':') && !host.starts_with('[') { format!("[{host}]") } else { host.clone() };
            let endpoint = Endpoint::from_shared(format!("{scheme}://{endpoint_host}:{port}"))
                .map_err(|e| format!("Invalid gRPC endpoint: {e}"))?.connect_timeout(timeout_duration).timeout(timeout_duration);
            let tls_required = tls || input.root_ca_pem.as_ref().map(|v| !v.trim().is_empty()).unwrap_or(false)
                || input.client_cert_pem.as_ref().map(|v| !v.trim().is_empty()).unwrap_or(false)
                || input.client_key_pem.as_ref().map(|v| !v.trim().is_empty()).unwrap_or(false);
            let endpoint = if tls_required {
                let mut tls_config = ClientTlsConfig::new().domain_name(host.clone());
                if let Some(ca) = input.root_ca_pem.as_ref().filter(|v| !v.trim().is_empty()) { tls_config = tls_config.ca_certificate(tonic::transport::Certificate::from_pem(ca)); }
                match (input.client_cert_pem.as_ref().filter(|v| !v.trim().is_empty()), input.client_key_pem.as_ref().filter(|v| !v.trim().is_empty())) {
                    (Some(cert), Some(key)) => { tls_config = tls_config.identity(tonic::transport::Identity::from_pem(cert, key)); }
                    (None, None) => {}
                    _ => return Err("Both client certificate and private key are required for gRPC mTLS connection testing.".into()),
                }
                endpoint.tls_config(tls_config).map_err(|e| e.to_string())?
            } else { endpoint };
            match timeout(timeout_duration, async {
                let channel: Channel = endpoint.connect().await.map_err(|e| e.to_string())?;
                let mut grpc = tonic::client::Grpc::new(channel);
                grpc.ready().await.map_err(|e| e.to_string())?;
                Ok::<(), String>(())
            }).await {
                Ok(Ok(())) => {
                    let ms = connect_started.elapsed().as_secs_f64()*1000.0;
                    Ok(output("connected", Some(true), Some(true), "gRPC transport connected and HTTP/2 channel became ready. No application RPC was invoked.".into(), host, port, dns_ms, ms, 0.0, started.elapsed().as_secs_f64()*1000.0, address_strings, None))
                }
                Ok(Err(error)) => Ok(output("failed", Some(false), Some(false), format!("gRPC handshake failed: {error}"), host, port, dns_ms, connect_started.elapsed().as_secs_f64()*1000.0, 0.0, started.elapsed().as_secs_f64()*1000.0, address_strings, None)),
                Err(_) => Ok(output("failed", Some(false), Some(false), "gRPC connection timed out".into(), host, port, dns_ms, connect_started.elapsed().as_secs_f64()*1000.0, 0.0, started.elapsed().as_secs_f64()*1000.0, address_strings, None)),
            }
        }
        "mqtt" => {
            let connect_started = Instant::now();
            let client_id = format!("wirebench-probe-{}", std::process::id());
            let transport = match url.scheme() { "mqtts" | "tls" | "ssl" => Some("tls"), "ws" => Some("ws"), "wss" => Some("wss"), _ => input.mqtt_transport.as_deref() };
            let is_v5 = input.mqtt_version.as_deref() == Some("5.0");
            if is_v5 {
                let mut options = mqtt5::MqttOptions::new(client_id, host.clone(), port);
                options.set_keep_alive(Duration::from_secs(5));
                if let Some(user) = input.username.clone().filter(|value| !value.is_empty()) { options.set_credentials(user, input.password.clone().unwrap_or_default()); }
                match transport { Some("ws") => { options.set_transport(Transport::ws()); }, Some("wss") => { options.set_transport(Transport::wss_with_default_config()); }, Some("tls") => { options.set_transport(Transport::tls_with_default_config()); }, _ => {} }
                let (_client, mut eventloop) = mqtt5::AsyncClient::new(options, 8);
                let result = timeout(timeout_duration, async { loop { match eventloop.poll().await.map_err(|e| e.to_string())? { mqtt5::Event::Incoming(mqtt5::Incoming::ConnAck(ack)) => return Ok::<String,String>(format!("MQTT 5 CONNACK received ({:?}).", ack.code)), _ => {} } } }).await;
                match result {
                    Ok(Ok(message)) => { let ms=connect_started.elapsed().as_secs_f64()*1000.0; Ok(output("connected",Some(true),Some(true),message,host,port,dns_ms,0.0,ms,started.elapsed().as_secs_f64()*1000.0,address_strings,None)) },
                    Ok(Err(error)) => Ok(output("failed",Some(false),Some(false),format!("MQTT 5 handshake failed: {error}"),host,port,dns_ms,0.0,connect_started.elapsed().as_secs_f64()*1000.0,started.elapsed().as_secs_f64()*1000.0,address_strings,None)),
                    Err(_) => Ok(output("failed",Some(false),Some(false),"MQTT 5 handshake timed out".into(),host,port,dns_ms,0.0,connect_started.elapsed().as_secs_f64()*1000.0,started.elapsed().as_secs_f64()*1000.0,address_strings,None)),
                }
            } else {
                let mut options = MqttOptions::new(client_id, host.clone(), port);
                options.set_keep_alive(Duration::from_secs(5));
                options.set_clean_session(true);
                if let Some(user) = input.username.clone().filter(|value| !value.is_empty()) { options.set_credentials(user, input.password.clone().unwrap_or_default()); }
                match transport { Some("ws") => { options.set_transport(Transport::ws()); }, Some("wss") => { options.set_transport(Transport::wss_with_default_config()); }, Some("tls") => { options.set_transport(Transport::tls_with_default_config()); }, _ => {} }
                let (_client, mut eventloop) = AsyncClient::new(options, 8);
                let result = timeout(timeout_duration, async { loop { match eventloop.poll().await.map_err(|e| e.to_string())? { Event::Incoming(Packet::ConnAck(_)) => return Ok::<String,String>("MQTT 3.1.1 CONNACK received.".into()), _ => {} } } }).await;
                match result {
                    Ok(Ok(message)) => { let ms=connect_started.elapsed().as_secs_f64()*1000.0; Ok(output("connected",Some(true),Some(true),message,host,port,dns_ms,0.0,ms,started.elapsed().as_secs_f64()*1000.0,address_strings,None)) },
                    Ok(Err(error)) => Ok(output("failed",Some(false),Some(false),format!("MQTT handshake failed: {error}"),host,port,dns_ms,0.0,connect_started.elapsed().as_secs_f64()*1000.0,started.elapsed().as_secs_f64()*1000.0,address_strings,None)),
                    Err(_) => Ok(output("failed",Some(false),Some(false),"MQTT handshake timed out".into(),host,port,dns_ms,0.0,connect_started.elapsed().as_secs_f64()*1000.0,started.elapsed().as_secs_f64()*1000.0,address_strings,None)),
                }
            }
        }
        "tcp" => {
            let connect_started = Instant::now();
            match timeout(timeout_duration, connect_tcp_socket(&host, port, &addresses)).await {
                Ok(Ok(stream)) => {
                    let connect_ms = connect_started.elapsed().as_secs_f64()*1000.0;
                    if tls {
                        let mut roots = tokio_rustls::rustls::RootCertStore::empty();
                        roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
                        if let Some(ca_pem) = input.root_ca_pem.as_ref().filter(|v| !v.trim().is_empty()) {
                            let mut reader = std::io::BufReader::new(std::io::Cursor::new(ca_pem.as_bytes()));
                            let certs = rustls_pemfile::certs(&mut reader).collect::<Result<Vec<_>, _>>().map_err(|e| format!("Invalid probe CA PEM: {e}"))?;
                            for cert in certs { roots.add(cert).map_err(|e| format!("Invalid probe CA certificate: {e}"))?; }
                        }
                        let provider = tokio_rustls::rustls::crypto::CryptoProvider::get_default().cloned().ok_or("No Rustls CryptoProvider installed")?;
                        let builder = tokio_rustls::rustls::ClientConfig::builder_with_provider(provider).with_safe_default_protocol_versions().map_err(|e|e.to_string())?.with_root_certificates(roots);
                        let config = match (input.client_cert_pem.as_ref().filter(|v| !v.trim().is_empty()), input.client_key_pem.as_ref().filter(|v| !v.trim().is_empty())) {
                            (Some(cert_pem), Some(key_pem)) => {
                                let mut cert_reader = std::io::BufReader::new(std::io::Cursor::new(cert_pem.as_bytes()));
                                let certs = rustls_pemfile::certs(&mut cert_reader).collect::<Result<Vec<_>, _>>().map_err(|e| format!("Invalid probe client certificate: {e}"))?;
                                let mut key_reader = std::io::BufReader::new(std::io::Cursor::new(key_pem.as_bytes()));
                                let key = rustls_pemfile::private_key(&mut key_reader).map_err(|e| e.to_string())?.ok_or("Probe client key is empty")?;
                                builder.with_client_auth_cert(certs, key).map_err(|e| e.to_string())?
                            }
                            (None, None) => builder.with_no_client_auth(),
                            _ => return Err("Both client certificate and private key are required for TCP mTLS connection testing.".into()),
                        };
                        let server_name = tokio_rustls::rustls::pki_types::ServerName::try_from(host.clone()).map_err(|e|e.to_string())?;
                        let handshake_started = Instant::now();
                        match timeout(timeout_duration, tokio_rustls::TlsConnector::from(std::sync::Arc::new(config)).connect(server_name, stream)).await {
                            Ok(Ok(_tls_stream)) => { let hs=handshake_started.elapsed().as_secs_f64()*1000.0; Ok(output("connected",Some(true),Some(true),"TCP connection and TLS handshake succeeded.".into(),host,port,dns_ms,connect_ms,hs,started.elapsed().as_secs_f64()*1000.0,address_strings,None)) },
                            Ok(Err(e)) => Ok(output("failed",Some(false),Some(false),format!("TLS handshake failed: {e}"),host,port,dns_ms,connect_ms,handshake_started.elapsed().as_secs_f64()*1000.0,started.elapsed().as_secs_f64()*1000.0,address_strings,None)),
                            Err(_) => Ok(output("failed",Some(false),Some(false),"TLS handshake timed out".into(),host,port,dns_ms,connect_ms,handshake_started.elapsed().as_secs_f64()*1000.0,started.elapsed().as_secs_f64()*1000.0,address_strings,None)),
                        }
                    } else { Ok(output("connected",Some(true),Some(true),"TCP socket connected successfully.".into(),host,port,dns_ms,connect_ms,0.0,started.elapsed().as_secs_f64()*1000.0,address_strings,None)) }
                }
                Ok(Err(error)) => Ok(output("failed",Some(false),Some(false),format!("TCP connect failed: {error}"),host,port,dns_ms,connect_started.elapsed().as_secs_f64()*1000.0,0.0,started.elapsed().as_secs_f64()*1000.0,address_strings,None)),
                Err(_) => Ok(output("failed",Some(false),Some(false),"TCP connect timed out".into(),host,port,dns_ms,connect_started.elapsed().as_secs_f64()*1000.0,0.0,started.elapsed().as_secs_f64()*1000.0,address_strings,None)),
            }
        }
        "udp" => {
            let socket = UdpSocket::bind("0.0.0.0:0").await.map_err(|e| format!("UDP local socket bind failed: {e}"))?;
            socket.connect((host.as_str(), port)).await.map_err(|e| format!("UDP socket setup failed: {e}"))?;
            Ok(output("unverified", None, None, "Local UDP socket is ready and the destination is configured. UDP has no connection handshake, so a successful connect cannot prove that the remote host or application is listening; send a protocol-specific datagram and wait for a reply to verify it.".into(), host, port, dns_ms, 0.0, 0.0, started.elapsed().as_secs_f64()*1000.0, address_strings, None))
        }
        other => Err(format!("Connection test is not implemented for protocol '{other}'")),
    }
}
