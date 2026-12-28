use futures_util::{SinkExt, StreamExt};
use reqwest::header::{HeaderName, HeaderValue};
use rumqttc::{AsyncClient, Event, MqttOptions, Packet, QoS, Transport};
use rumqttc::v5 as mqtt5;
use tokio_rustls::{rustls::{ClientConfig, RootCertStore, pki_types::ServerName}, TlsConnector};
use serde::Deserialize;
use serde_json::json;
use std::{collections::HashMap, sync::Arc, time::Duration};
use tauri::{AppHandle, Emitter, State};
use tokio_tungstenite::{connect_async, tungstenite::{client::IntoClientRequest, Message}};
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt},
    net::{TcpStream, UdpSocket},
    sync::{mpsc, watch, Mutex},
};

#[derive(Default)]
pub struct ProtocolState {
    mqtt_clients: Mutex<HashMap<String, AsyncClient>>,
    mqtt5_clients: Mutex<HashMap<String, mqtt5::AsyncClient>>,
    tcp_writers: Mutex<HashMap<String, mpsc::Sender<Vec<u8>>>>,
    udp_sockets: Mutex<HashMap<String, Arc<UdpSocket>>>,
    websocket_senders: Mutex<HashMap<String, mpsc::Sender<Message>>>,
    cancellations: Mutex<HashMap<String, watch::Sender<bool>>>,
}

fn emit(app: &AppHandle, session_id: &str, protocol: &str, kind: &str, data: serde_json::Value) {
    let _ = app.emit("protocol-event", json!({
        "sessionId": session_id,
        "protocol": protocol,
        "kind": kind,
        "data": data,
        "timestamp": chrono_free_timestamp()
    }));
}

fn chrono_free_timestamp() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
}

fn new_session_id(prefix: &str) -> String {
    format!("{}-{}-{}", prefix, std::process::id(), chrono_free_timestamp())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MqttConnectInput {
    pub host: String,
    pub port: u16,
    pub client_id: Option<String>,
    pub username: Option<String>,
    pub password: Option<String>,
    pub keep_alive_secs: Option<u64>,
    pub clean_session: Option<bool>,
    pub tls: Option<bool>,
    pub transport: Option<String>,
}

#[tauri::command]
pub async fn mqtt_connect(
    app: AppHandle,
    state: State<'_, ProtocolState>,
    input: MqttConnectInput,
) -> Result<String, String> {
    let host = input.host.trim().to_string();
    if host.is_empty() { return Err("MQTT broker host is required".into()); }
    let client_id = input.client_id.filter(|v| !v.trim().is_empty())
        .unwrap_or_else(|| format!("wirebench-{}", new_session_id("mqtt")));
    let mut options = MqttOptions::new(client_id, host.clone(), input.port);
    options.set_keep_alive(Duration::from_secs(input.keep_alive_secs.unwrap_or(30).clamp(5, 600)));
    options.set_clean_session(input.clean_session.unwrap_or(true));
    options.set_max_packet_size(16 * 1024 * 1024, 16 * 1024 * 1024);
    if let Some(username) = input.username.filter(|v| !v.is_empty()) {
        options.set_credentials(username, input.password.unwrap_or_default());
    }
    match input.transport.as_deref() {
        Some("ws") => { options.set_transport(Transport::ws()); }
        Some("wss") => { options.set_transport(Transport::wss_with_default_config()); }
        Some("tls") => { options.set_transport(Transport::tls_with_default_config()); }
        _ if input.tls.unwrap_or(false) => { options.set_transport(Transport::tls_with_default_config()); }
        _ => {}
    }

    let session_id = new_session_id("mqtt");
    let (client, mut eventloop) = AsyncClient::new(options, 128);
    let (cancel_tx, mut cancel_rx) = watch::channel(false);
    state.mqtt_clients.lock().await.insert(session_id.clone(), client);
    state.cancellations.lock().await.insert(session_id.clone(), cancel_tx);

    let task_app = app.clone();
    let task_id = session_id.clone();
    tauri::async_runtime::spawn(async move {
        emit(&task_app, &task_id, "mqtt", "connecting", json!({"host":host,"port":input.port}));
        loop {
            tokio::select! {
                changed = cancel_rx.changed() => {
                    if changed.is_err() || *cancel_rx.borrow() { break; }
                },
                result = eventloop.poll() => match result {
                    Ok(Event::Incoming(Packet::ConnAck(ack))) => {
                        emit(&task_app, &task_id, "mqtt", "connected", json!({"sessionPresent":ack.session_present}));
                    }
                    Ok(Event::Incoming(Packet::Publish(publish))) => {
                        let payload = String::from_utf8_lossy(&publish.payload).to_string();
                        let hex = publish.payload.iter().map(|b| format!("{:02X}", b)).collect::<Vec<_>>().join(" ");
                        emit(&task_app, &task_id, "mqtt", "message", json!({
                            "topic":publish.topic,
                            "payload":payload,
                            "hex":hex,
                            "qos":format!("{:?}",publish.qos),
                            "retain":publish.retain,
                            "duplicate":publish.dup,
                            "size":publish.payload.len()
                        }));
                    }
                    Ok(Event::Incoming(packet)) => {
                        emit(&task_app, &task_id, "mqtt", "packet", json!({"packet":format!("{:?}",packet)}));
                    }
                    Ok(Event::Outgoing(packet)) => {
                        emit(&task_app, &task_id, "mqtt", "outgoing", json!({"packet":format!("{:?}",packet)}));
                    }
                    Err(error) => {
                        emit(&task_app, &task_id, "mqtt", "error", json!({"message":error.to_string()}));
                        tokio::time::sleep(Duration::from_millis(500)).await;
                    }
                }
            }
        }
        emit(&task_app, &task_id, "mqtt", "disconnected", json!({}));
    });
    Ok(session_id)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MqttPublishInput {
    pub session_id: String,
    pub topic: String,
    pub payload: String,
    pub qos: u8,
    pub retain: bool,
    pub encoding: Option<String>,
}

#[tauri::command]
pub async fn mqtt_publish(state: State<'_, ProtocolState>, input: MqttPublishInput) -> Result<(), String> {
    let client = state.mqtt_clients.lock().await.get(&input.session_id).cloned().ok_or("MQTT session not found")?;
    let qos = match input.qos { 0 => QoS::AtMostOnce, 1 => QoS::AtLeastOnce, 2 => QoS::ExactlyOnce, _ => return Err("QoS must be 0, 1 or 2".into()) };
    let payload = decode_payload(&input.payload, input.encoding.as_deref().unwrap_or("text"))?;
    client.publish(input.topic, qos, input.retain, payload).await.map_err(|e| e.to_string())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MqttSubscribeInput { pub session_id: String, pub topic: String, pub qos: u8 }

#[tauri::command]
pub async fn mqtt_subscribe(state: State<'_, ProtocolState>, input: MqttSubscribeInput) -> Result<(), String> {
    let client = state.mqtt_clients.lock().await.get(&input.session_id).cloned().ok_or("MQTT session not found")?;
    let qos = match input.qos { 0 => QoS::AtMostOnce, 1 => QoS::AtLeastOnce, 2 => QoS::ExactlyOnce, _ => return Err("QoS must be 0, 1 or 2".into()) };
    client.subscribe(input.topic, qos).await.map_err(|e| e.to_string())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Mqtt5ConnectInput {
    pub host: String,
    pub port: u16,
    pub client_id: Option<String>,
    pub username: Option<String>,
    pub password: Option<String>,
    pub keep_alive_secs: Option<u64>,
    pub clean_start: Option<bool>,
    pub transport: Option<String>,
}

#[tauri::command]
pub async fn mqtt5_connect(app: AppHandle, state: State<'_, ProtocolState>, input: Mqtt5ConnectInput) -> Result<String, String> {
    let host = input.host.trim().to_string();
    if host.is_empty() { return Err("MQTT broker host is required".into()); }
    let client_id = input.client_id.filter(|v| !v.trim().is_empty())
        .unwrap_or_else(|| format!("wirebench-v5-{}", new_session_id("mqtt")));
    let mut options = mqtt5::MqttOptions::new(client_id, host.clone(), input.port);
    options.set_keep_alive(Duration::from_secs(input.keep_alive_secs.unwrap_or(30).clamp(5, 600)));
    options.set_clean_start(input.clean_start.unwrap_or(true));
    if let Some(username) = input.username.filter(|v| !v.is_empty()) {
        options.set_credentials(username, input.password.unwrap_or_default());
    }
    match input.transport.as_deref() {
        Some("ws") => { options.set_transport(Transport::ws()); }
        Some("wss") => { options.set_transport(Transport::wss_with_default_config()); }
        Some("tls") => { options.set_transport(Transport::tls_with_default_config()); }
        _ => {}
    }

    let session_id = new_session_id("mqtt5");
    let (client, mut eventloop) = mqtt5::AsyncClient::new(options, 128);
    let (cancel_tx, mut cancel_rx) = watch::channel(false);
    state.mqtt5_clients.lock().await.insert(session_id.clone(), client);
    state.cancellations.lock().await.insert(session_id.clone(), cancel_tx);
    let task_app = app.clone();
    let task_id = session_id.clone();
    tauri::async_runtime::spawn(async move {
        emit(&task_app, &task_id, "mqtt5", "connecting", json!({"host":host,"port":input.port,"mqttVersion":5}));
        loop {
            tokio::select! {
                changed = cancel_rx.changed() => { if changed.is_err() || *cancel_rx.borrow() { break; } },
                result = eventloop.poll() => match result {
                    Ok(mqtt5::Event::Incoming(mqtt5::Incoming::ConnAck(ack))) =>
                        emit(&task_app, &task_id, "mqtt5", "connected", json!({"sessionPresent":ack.session_present,"reasonCode":format!("{:?}",ack.code)})),
                    Ok(mqtt5::Event::Incoming(mqtt5::Incoming::Publish(publish))) => {
                        let topic = String::from_utf8_lossy(publish.topic.as_ref()).into_owned();
                        let payload = String::from_utf8_lossy(publish.payload.as_ref()).into_owned();
                        let hex = publish.payload.iter().map(|b| format!("{:02X}", b)).collect::<Vec<_>>().join(" ");
                        emit(&task_app, &task_id, "mqtt5", "message", json!({
                            "topic":topic,"payload":payload,"hex":hex,"qos":format!("{:?}",publish.qos),
                            "retain":publish.retain,"duplicate":publish.dup,"size":publish.payload.len()
                        }));
                    }
                    Ok(mqtt5::Event::Incoming(packet)) => emit(&task_app, &task_id, "mqtt5", "packet", json!({"packet":format!("{:?}",packet)})),
                    Ok(mqtt5::Event::Outgoing(packet)) => emit(&task_app, &task_id, "mqtt5", "outgoing", json!({"packet":format!("{:?}",packet)})),
                    Err(error) => {
                        emit(&task_app, &task_id, "mqtt5", "error", json!({"message":error.to_string()}));
                        tokio::time::sleep(Duration::from_millis(500)).await;
                    }
                }
            }
        }
        emit(&task_app, &task_id, "mqtt5", "disconnected", json!({}));
    });
    Ok(session_id)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Mqtt5PublishInput {
    pub session_id: String,
    pub topic: String,
    pub payload: String,
    pub qos: u8,
    pub retain: bool,
    pub encoding: Option<String>,
    pub content_type: Option<String>,
    pub payload_format_indicator: Option<bool>,
    pub message_expiry_secs: Option<u32>,
}

#[tauri::command]
pub async fn mqtt5_publish(state: State<'_, ProtocolState>, input: Mqtt5PublishInput) -> Result<(), String> {
    let client = state.mqtt5_clients.lock().await.get(&input.session_id).cloned().ok_or("MQTT 5 session not found")?;
    let qos = match input.qos {
        0 => mqtt5::mqttbytes::QoS::AtMostOnce,
        1 => mqtt5::mqttbytes::QoS::AtLeastOnce,
        2 => mqtt5::mqttbytes::QoS::ExactlyOnce,
        _ => return Err("QoS must be 0, 1 or 2".into())
    };
    let payload = decode_payload(&input.payload, input.encoding.as_deref().unwrap_or("text"))?;
    let mut properties = mqtt5::mqttbytes::v5::PublishProperties::default();
    properties.content_type = input.content_type;
    properties.payload_format_indicator = input.payload_format_indicator.map(|value| if value { 1 } else { 0 });
    properties.message_expiry_interval = input.message_expiry_secs;
    client.publish_with_properties(input.topic, qos, input.retain, payload, properties)
        .await.map_err(|e| e.to_string())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Mqtt5SubscribeInput { pub session_id: String, pub topic: String, pub qos: u8 }

#[tauri::command]
pub async fn mqtt5_subscribe(state: State<'_, ProtocolState>, input: Mqtt5SubscribeInput) -> Result<(), String> {
    let client = state.mqtt5_clients.lock().await.get(&input.session_id).cloned().ok_or("MQTT 5 session not found")?;
    let qos = match input.qos {
        0 => mqtt5::mqttbytes::QoS::AtMostOnce,
        1 => mqtt5::mqttbytes::QoS::AtLeastOnce,
        2 => mqtt5::mqttbytes::QoS::ExactlyOnce,
        _ => return Err("QoS must be 0, 1 or 2".into())
    };
    client.subscribe(input.topic, qos).await.map_err(|e| e.to_string())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebSocketConnectInput {
    pub url: String,
    pub headers: Vec<(String, String)>,
    pub subprotocol: Option<String>,
}

#[tauri::command]
pub async fn websocket_connect(
    app: AppHandle,
    state: State<'_, ProtocolState>,
    input: WebSocketConnectInput,
) -> Result<String, String> {
    let mut request = input.url.as_str().into_client_request()
        .map_err(|e| format!("Invalid WebSocket URL: {e}"))?;
    for (name, value) in input.headers {
        let key = http::HeaderName::from_bytes(name.as_bytes())
            .map_err(|e| format!("Invalid WebSocket header '{name}': {e}"))?;
        let val = http::HeaderValue::from_str(&value)
            .map_err(|e| format!("Invalid WebSocket header value for '{name}': {e}"))?;
        request.headers_mut().insert(key, val);
    }
    if let Some(protocol) = input.subprotocol.as_ref().filter(|v| !v.trim().is_empty()) {
        request.headers_mut().insert(
            "sec-websocket-protocol",
            http::HeaderValue::from_str(protocol).map_err(|e| format!("Invalid WebSocket subprotocol: {e}"))?
        );
    }

    let (socket, response) = connect_async(request).await
        .map_err(|e| format!("WebSocket handshake failed: {e}"))?;
    let session_id = new_session_id("websocket");
    let (cancel_tx, mut cancel_rx) = watch::channel(false);
    let (out_tx, mut out_rx) = mpsc::channel::<Message>(128);
    state.cancellations.lock().await.insert(session_id.clone(), cancel_tx);
    state.websocket_senders.lock().await.insert(session_id.clone(), out_tx.clone());
    let pong_tx = out_tx.clone();
    let task_app = app.clone();
    let task_id = session_id.clone();
    tauri::async_runtime::spawn(async move {
        let (mut sink, mut stream) = socket.split();
        emit(&task_app, &task_id, "websocket", "connected", json!({
            "status": response.status().as_u16(),
            "headers": response.headers().iter().map(|(k,v)|(k.to_string(),v.to_str().unwrap_or("<binary>").to_string())).collect::<Vec<_>>()
        }));
        loop {
            tokio::select! {
                changed = cancel_rx.changed() => {
                    if changed.is_err() || *cancel_rx.borrow() { break; }
                },
                outgoing = out_rx.recv() => match outgoing {
                    Some(message) => {
                        if let Err(error) = sink.send(message).await {
                            emit(&task_app, &task_id, "websocket", "error", json!({"message":error.to_string()}));
                            break;
                        }
                    }
                    None => break,
                },
                incoming = stream.next() => match incoming {
                    Some(Ok(Message::Text(text))) => emit(&task_app, &task_id, "websocket", "message", json!({"type":"text","text":text.to_string()})),
                    Some(Ok(Message::Binary(bytes))) => emit(&task_app, &task_id, "websocket", "message", json!({"type":"binary", "payload":bytes_event(bytes.as_ref())})),
                    Some(Ok(Message::Ping(bytes))) => {
                        let _ = pong_tx.send(Message::Pong(bytes)).await;
                        emit(&task_app, &task_id, "websocket", "control", json!({"type":"ping"}));
                    }
                    Some(Ok(Message::Pong(_))) => emit(&task_app, &task_id, "websocket", "control", json!({"type":"pong"})),
                    Some(Ok(Message::Close(frame))) => {
                        emit(&task_app, &task_id, "websocket", "closed", json!({"reason":frame.map(|f|f.reason.to_string()).unwrap_or_default()}));
                        break;
                    }
                    Some(Ok(_)) => {}
                    Some(Err(error)) => { emit(&task_app, &task_id, "websocket", "error", json!({"message":error.to_string()})); break; }
                    None => break,
                }
            }
        }
        emit(&task_app, &task_id, "websocket", "disconnected", json!({}));
    });
    Ok(session_id)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebSocketSendInput {
    pub session_id: String,
    pub payload: String,
    pub encoding: Option<String>,
}

#[tauri::command]
pub async fn websocket_send(state: State<'_, ProtocolState>, input: WebSocketSendInput) -> Result<(), String> {
    let sender = state.websocket_senders.lock().await.get(&input.session_id).cloned()
        .ok_or("WebSocket session not found")?;
    let message = if input.encoding.as_deref() == Some("hex") {
        Message::Binary(decode_payload(&input.payload, "hex")?.into())
    } else {
        Message::Text(input.payload.into())
    };
    sender.send(message).await.map_err(|_| "WebSocket connection is closed".to_string())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SseStartInput {
    pub url: String,
    pub headers: Vec<(String, String)>,
    pub last_event_id: Option<String>,
    pub auto_reconnect: Option<bool>,
    pub max_reconnect_delay_ms: Option<u64>,
}

#[tauri::command]
pub async fn sse_start(app: AppHandle, state: State<'_, ProtocolState>, input: SseStartInput) -> Result<String, String> {
    let mut headers = reqwest::header::HeaderMap::new();
    for (name, value) in &input.headers {
        let key = HeaderName::from_bytes(name.as_bytes()).map_err(|e| format!("Invalid header {name}: {e}"))?;
        let val = HeaderValue::from_str(value).map_err(|e| format!("Invalid value for {name}: {e}"))?;
        headers.insert(key, val);
    }
    let client = reqwest::Client::builder()
        .default_headers(headers)
        .timeout(Duration::from_secs(24 * 60 * 60))
        .build().map_err(|e| e.to_string())?;
    let session_id = new_session_id("sse");
    let (cancel_tx, mut cancel_rx) = watch::channel(false);
    state.cancellations.lock().await.insert(session_id.clone(), cancel_tx);
    let task_app = app.clone();
    let task_id = session_id.clone();
    tauri::async_runtime::spawn(async move {
        let auto_reconnect = input.auto_reconnect.unwrap_or(true);
        let max_delay = input.max_reconnect_delay_ms.unwrap_or(30_000).clamp(1_000, 120_000);
        let mut last_event_id = input.last_event_id.clone().unwrap_or_default();
        let mut retry_delay = 1_000u64;
        loop {
            if *cancel_rx.borrow() { break; }
            let mut request = client.get(&input.url).header("accept", "text/event-stream");
            if !last_event_id.is_empty() { request = request.header("last-event-id", &last_event_id); }
            let response_result = tokio::select! {
                changed = cancel_rx.changed() => {
                    if changed.is_err() || *cancel_rx.borrow() { break; }
                    continue;
                },
                result = request.send() => result
            };
            let response = match response_result {
                Ok(response) if response.status().is_success() => response,
                Ok(response) => {
                    let status = response.status().as_u16();
                    emit(&task_app, &task_id, "sse", "error", json!({"message":format!("SSE server returned HTTP {status}")}));
                    if !auto_reconnect { break; }
                    response_placeholder_sleep(&mut cancel_rx, retry_delay).await;
                    retry_delay = (retry_delay * 2).min(max_delay);
                    continue;
                }
                Err(error) => {
                    emit(&task_app, &task_id, "sse", "error", json!({"message":error.to_string()}));
                    if !auto_reconnect { break; }
                    response_placeholder_sleep(&mut cancel_rx, retry_delay).await;
                    retry_delay = (retry_delay * 2).min(max_delay);
                    continue;
                }
            };
            let status = response.status();
            emit(&task_app, &task_id, "sse", "connected", json!({"status":status.as_u16(),"lastEventId":last_event_id}));
            retry_delay = 1_000;
            let mut stream = response.bytes_stream();
            let mut buffer = String::new();
            let mut event_name = String::new();
            let mut event_id = String::new();
            let mut data_lines: Vec<String> = Vec::new();
            let mut cancelled = false;
            loop {
                tokio::select! {
                    changed = cancel_rx.changed() => {
                        if changed.is_err() || *cancel_rx.borrow() { cancelled = true; break; }
                    },
                    next = stream.next() => match next {
                        Some(Ok(chunk)) => {
                            buffer.push_str(&String::from_utf8_lossy(&chunk));
                            while let Some(pos) = buffer.find('\n') {
                                let line = buffer[..pos].trim_end_matches('\r').to_string();
                                buffer.drain(..=pos);
                                if line.is_empty() {
                                    if !data_lines.is_empty() {
                                        if !event_id.is_empty() { last_event_id = event_id.clone(); }
                                        emit(&task_app, &task_id, "sse", "message", json!({
                                            "event":if event_name.is_empty(){"message"}else{event_name.as_str()},
                                            "id":event_id,"data":data_lines.join("\n")
                                        }));
                                    }
                                    event_name.clear();
                                    data_lines.clear();
                                } else if line.starts_with(':') {
                                    continue;
                                } else if let Some((field, value)) = line.split_once(':') {
                                    let value = value.strip_prefix(' ').unwrap_or(value);
                                    match field {
                                        "event" => event_name = value.to_string(),
                                        "data" => data_lines.push(value.to_string()),
                                        "id" => {
                                            event_id = value.to_string();
                                            last_event_id = event_id.clone();
                                        },
                                        "retry" => if let Ok(ms) = value.parse::<u64>() { retry_delay = ms.clamp(1_000, max_delay); },
                                        _ => {}
                                    }
                                } else if line == "data" {
                                    data_lines.push(String::new());
                                }
                            }
                        }
                        Some(Err(error)) => {
                            emit(&task_app, &task_id, "sse", "error", json!({"message":error.to_string()}));
                            break;
                        }
                        None => break,
                    }
                }
            }
            if cancelled { break; }
            emit(&task_app, &task_id, "sse", "disconnected", json!({"willReconnect":auto_reconnect,"lastEventId":last_event_id}));
            if !auto_reconnect { break; }
            response_placeholder_sleep(&mut cancel_rx, retry_delay).await;
            retry_delay = (retry_delay * 2).min(max_delay);
        }
        emit(&task_app, &task_id, "sse", "stopped", json!({}));
    });
    Ok(session_id)
}

async fn response_placeholder_sleep(cancel_rx: &mut watch::Receiver<bool>, millis: u64) {
    tokio::select! {
        _ = tokio::time::sleep(Duration::from_millis(millis)) => {},
        _ = cancel_rx.changed() => {},
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SocketConnectInput {
    pub host: String,
    pub port: u16,
    pub protocol: String,
    pub tls: Option<bool>,
    pub server_name: Option<String>,
    pub root_ca_pem: Option<String>,
    pub client_cert_pem: Option<String>,
    pub client_key_pem: Option<String>,
}

#[tauri::command]
pub async fn socket_connect(app: AppHandle, state: State<'_, ProtocolState>, input: SocketConnectInput) -> Result<String, String> {
    let host = input.host.trim().to_string();
    if host.is_empty() { return Err("Host is required".into()); }
    let session_id = new_session_id(&input.protocol);
    let task_app = app.clone();
    let task_id = session_id.clone();
    match input.protocol.as_str() {
        "tcp" => {
            let tcp = TcpStream::connect((host.as_str(), input.port)).await
                .map_err(|e| format!("TCP connect failed: {e}"))?;
            tcp.set_nodelay(true).ok();

            trait AsyncReadWrite: AsyncRead + AsyncWrite + Unpin + Send {}
            impl<T: AsyncRead + AsyncWrite + Unpin + Send> AsyncReadWrite for T {}

            let boxed: Box<dyn AsyncReadWrite> = if input.tls.unwrap_or(false) {
                let mut roots = RootCertStore::empty();
                roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
                if let Some(ca_pem) = input.root_ca_pem.as_ref().filter(|v| !v.trim().is_empty()) {
                    let mut reader = std::io::BufReader::new(std::io::Cursor::new(ca_pem.as_bytes()));
                    let certs = rustls_pemfile::certs(&mut reader).collect::<Result<Vec<_>, _>>()
                        .map_err(|e| format!("Invalid TCP root CA PEM: {e}"))?;
                    for cert in certs {
                        roots.add(cert).map_err(|e| format!("Invalid TCP root CA certificate: {e}"))?;
                    }
                }
                let provider = tokio_rustls::rustls::crypto::CryptoProvider::get_default()
                    .cloned()
                    .ok_or("No Rustls CryptoProvider is installed")?;
                let builder = ClientConfig::builder_with_provider(provider)
                    .with_safe_default_protocol_versions()
                    .map_err(|e| format!("Could not configure TLS protocol versions: {e}"))?
                    .with_root_certificates(roots);
                let config = match (
                    input.client_cert_pem.as_ref().filter(|v| !v.trim().is_empty()),
                    input.client_key_pem.as_ref().filter(|v| !v.trim().is_empty()),
                ) {
                    (Some(cert_pem), Some(key_pem)) => {
                        let mut cert_reader = std::io::BufReader::new(std::io::Cursor::new(cert_pem.as_bytes()));
                        let certs = rustls_pemfile::certs(&mut cert_reader).collect::<Result<Vec<_>, _>>()
                            .map_err(|e| format!("Invalid TCP client certificate PEM: {e}"))?;
                        let mut key_reader = std::io::BufReader::new(std::io::Cursor::new(key_pem.as_bytes()));
                        let key = rustls_pemfile::private_key(&mut key_reader)
                            .map_err(|e| format!("Invalid TCP client private key: {e}"))?
                            .ok_or("TCP client private key PEM contains no private key")?;
                        builder.with_client_auth_cert(certs, key)
                            .map_err(|e| format!("Invalid TCP mTLS identity: {e}"))?
                    }
                    (None, None) => builder.with_no_client_auth(),
                    _ => return Err("Both client certificate and private key are required for TCP mTLS.".into()),
                };
                let server_name = input.server_name.unwrap_or_else(|| host.clone());
                let server_name = ServerName::try_from(server_name)
                    .map_err(|e| format!("Invalid TLS server name: {e}"))?;
                let connector = TlsConnector::from(Arc::new(config));
                let stream = connector.connect(server_name, tcp).await
                    .map_err(|e| format!("TCP TLS handshake failed: {e}"))?;
                Box::new(stream)
            } else {
                let has_tls_material = input.client_cert_pem.as_ref().map(|v| !v.trim().is_empty()).unwrap_or(false)
                    || input.client_key_pem.as_ref().map(|v| !v.trim().is_empty()).unwrap_or(false)
                    || input.root_ca_pem.as_ref().map(|v| !v.trim().is_empty()).unwrap_or(false);
                if has_tls_material {
                    return Err("TCP certificate options require TLS to be enabled.".into());
                }
                Box::new(tcp)
            };

            let (mut reader, mut writer) = tokio::io::split(boxed);
            let (cancel_tx, mut cancel_rx) = watch::channel(false);
            state.cancellations.lock().await.insert(session_id.clone(), cancel_tx);
            let (tx, mut rx) = mpsc::channel::<Vec<u8>>(64);
            state.tcp_writers.lock().await.insert(session_id.clone(), tx);
            let tls_enabled = input.tls.unwrap_or(false);
            tauri::async_runtime::spawn(async move {
                emit(&task_app, &task_id, "tcp", "connected", json!({"host":host,"port":input.port,"tls":tls_enabled}));
                let mut buf = vec![0u8; 16 * 1024];
                loop {
                    tokio::select! {
                        changed = cancel_rx.changed() => { if changed.is_err() || *cancel_rx.borrow() { break; } },
                        outgoing = rx.recv() => match outgoing {
                            Some(bytes) => if let Err(e)=writer.write_all(&bytes).await {
                                emit(&task_app,&task_id,"tcp","error",json!({"message":e.to_string()})); break;
                            },
                            None => break
                        },
                        incoming = reader.read(&mut buf) => match incoming {
                            Ok(0) => break,
                            Ok(n) => emit(&task_app,&task_id,"tcp","data",bytes_event(&buf[..n])),
                            Err(e) => { emit(&task_app,&task_id,"tcp","error",json!({"message":e.to_string()})); break; }
                        }
                    }
                }
                emit(&task_app, &task_id, "tcp", "disconnected", json!({}));
            });
        }
        "udp" => {
            let socket = Arc::new(UdpSocket::bind("0.0.0.0:0").await.map_err(|e| format!("UDP bind failed: {e}"))?);
            socket.connect((host.as_str(), input.port)).await.map_err(|e| format!("UDP connect failed: {e}"))?;
            let (cancel_tx, mut cancel_rx) = watch::channel(false);
            state.cancellations.lock().await.insert(session_id.clone(), cancel_tx);
            state.udp_sockets.lock().await.insert(session_id.clone(), socket.clone());
            tauri::async_runtime::spawn(async move {
                emit(&task_app, &task_id, "udp", "connected", json!({"host":host,"port":input.port,"local":socket.local_addr().ok().map(|a|a.to_string())}));
                let mut buf = vec![0u8; 65_535];
                loop {
                    tokio::select! {
                        changed = cancel_rx.changed() => { if changed.is_err() || *cancel_rx.borrow() { break; } },
                        incoming = socket.recv(&mut buf) => match incoming {
                            Ok(n) => emit(&task_app, &task_id, "udp", "data", bytes_event(&buf[..n])),
                            Err(e) => { emit(&task_app,&task_id,"udp","error",json!({"message":e.to_string()})); break; }
                        }
                    }
                }
                emit(&task_app, &task_id, "udp", "disconnected", json!({}));
            });
        }
        other => return Err(format!("Unsupported socket protocol: {other}")),
    }
    Ok(session_id)
}

fn bytes_event(bytes: &[u8]) -> serde_json::Value {
    let text = String::from_utf8_lossy(bytes).to_string();
    let hex = bytes.iter().map(|b| format!("{:02X}", b)).collect::<Vec<_>>().join(" ");
    json!({"text":text,"hex":hex,"length":bytes.len()})
}

fn decode_payload(payload: &str, encoding: &str) -> Result<Vec<u8>, String> {
    if encoding != "hex" { return Ok(payload.as_bytes().to_vec()); }
    let compact: String = payload.chars().filter(|c| !c.is_whitespace() && *c != ':').collect();
    if compact.len() % 2 != 0 { return Err("Hex payload must contain an even number of digits".into()); }
    (0..compact.len()).step_by(2).map(|i| u8::from_str_radix(&compact[i..i+2],16).map_err(|e| format!("Invalid hex payload: {e}"))).collect()
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SocketSendInput { pub session_id: String, pub payload: String, pub encoding: Option<String> }

#[tauri::command]
pub async fn socket_send(state: State<'_, ProtocolState>, input: SocketSendInput) -> Result<(), String> {
    let bytes = decode_payload(&input.payload, input.encoding.as_deref().unwrap_or("text"))?;
    if let Some(sender) = state.tcp_writers.lock().await.get(&input.session_id).cloned() {
        sender.send(bytes).await.map_err(|_| "TCP connection is closed".to_string())?;
        return Ok(());
    }
    if let Some(socket) = state.udp_sockets.lock().await.get(&input.session_id).cloned() {
        socket.send(&bytes).await.map_err(|e| format!("UDP send failed: {e}"))?;
        return Ok(());
    }
    Err("Socket session not found".into())
}

#[tauri::command]
pub async fn protocol_session_stop(state: State<'_, ProtocolState>, session_id: String) -> Result<(), String> {
    let websocket_sender = { state.websocket_senders.lock().await.remove(&session_id) };
    if let Some(sender) = websocket_sender {
        let _ = sender.send(Message::Close(None)).await;
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    let mqtt_client = { state.mqtt_clients.lock().await.remove(&session_id) };
    if let Some(client) = mqtt_client {
        let _ = client.disconnect().await;
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    let mqtt5_client = { state.mqtt5_clients.lock().await.remove(&session_id) };
    if let Some(client) = mqtt5_client {
        let _ = client.disconnect().await;
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    let cancellation = { state.cancellations.lock().await.remove(&session_id) };
    if let Some(cancel) = cancellation { let _ = cancel.send(true); }
    state.tcp_writers.lock().await.remove(&session_id);
    state.udp_sockets.lock().await.remove(&session_id);
    Ok(())
}


#[cfg(test)]
mod tests {
    use super::decode_payload;

    #[test]
    fn decodes_hex_payload_with_spaces() {
        assert_eq!(decode_payload("48 65 6c 6c 6f", "hex").unwrap(), b"Hello");
    }

    #[test]
    fn rejects_odd_length_hex_payload() {
        assert!(decode_payload("ABC", "hex").is_err());
    }

    #[test]
    fn preserves_text_payload_bytes() {
        assert_eq!(decode_payload("hello", "text").unwrap(), b"hello");
    }
}
