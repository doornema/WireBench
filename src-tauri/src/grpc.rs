use bytes::{Buf, BufMut};
use http::uri::PathAndQuery;
use prost::Message as _;
use prost_reflect::{DescriptorPool, DynamicMessage, Kind, MessageDescriptor};
use base64::Engine as _;
use serde::{Deserialize, Serialize};
use serde::de::DeserializeSeed;
use tonic::codec::{Codec, DecodeBuf, Decoder, EncodeBuf, Encoder};
use tonic::transport::{Channel, ClientTlsConfig, Endpoint};
use tonic::{Request, Status};
use std::path::PathBuf;
use std::{net::IpAddr, time::Instant};
use tokio::net::lookup_host;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GrpcInput {
    pub endpoint: String,
    pub service: String,
    pub method: String,
    pub proto_source: String,
    pub include_dir: Option<String>,
    pub descriptor_set_base64: Option<String>,
    pub body: String,
    pub metadata: Vec<(String, String)>,
    pub timeout_ms: Option<u64>,
    pub tls: Option<bool>,
    pub client_cert_pem: Option<String>,
    pub client_key_pem: Option<String>,
    pub root_ca_pem: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProtoMethod {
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
pub struct ProtoField {
    pub name: String,
    pub json_name: String,
    pub kind: String,
    pub type_name: Option<String>,
    pub repeated: bool,
    pub map: bool,
    pub required: bool,
    pub supports_presence: bool,
    pub oneof: Option<String>,
    pub enum_values: Vec<String>,
    pub fields: Vec<ProtoField>,
    pub map_key_type: Option<String>,
    pub map_value_type: Option<String>,
}

fn proto_kind_name(kind: &Kind) -> &'static str {
    match kind {
        Kind::Double => "double",
        Kind::Float => "float",
        Kind::Int32 => "int32",
        Kind::Int64 => "int64",
        Kind::Uint32 => "uint32",
        Kind::Uint64 => "uint64",
        Kind::Sint32 => "sint32",
        Kind::Sint64 => "sint64",
        Kind::Fixed32 => "fixed32",
        Kind::Fixed64 => "fixed64",
        Kind::Sfixed32 => "sfixed32",
        Kind::Sfixed64 => "sfixed64",
        Kind::Bool => "bool",
        Kind::String => "string",
        Kind::Bytes => "bytes",
        Kind::Message(_) => "message",
        Kind::Enum(_) => "enum",
    }
}

pub fn describe_proto_fields(
    descriptor: &MessageDescriptor,
    depth: usize,
    ancestors: &mut Vec<String>,
) -> Vec<ProtoField> {
    // Bound recursive schemas (e.g. Node { Node parent = 1; }) so a legal
    // recursive Proto definition cannot create an infinitely deep UI schema.
    if depth >= 5 || ancestors.iter().any(|name| name == descriptor.full_name()) {
        return Vec::new();
    }

    let current_name = descriptor.full_name().to_string();
    ancestors.push(current_name);

    let fields = descriptor.fields().map(|field| {
        let kind = field.kind();
        let is_map = field.is_map();
        let mut type_name = None;
        let mut enum_values = Vec::new();
        let mut nested_fields = Vec::new();
        let mut map_key_type = None;
        let mut map_value_type = None;

        match &kind {
            Kind::Message(message) if is_map => {
                type_name = Some(message.full_name().to_string());
                let key_field = message.fields().find(|item| item.number() == 1);
                let value_field = message.fields().find(|item| item.number() == 2);
                if let Some(key) = key_field {
                    map_key_type = Some(proto_kind_name(&key.kind()).to_string());
                }
                if let Some(value) = value_field {
                    let value_kind = value.kind();
                    map_value_type = Some(proto_kind_name(&value_kind).to_string());
                    match &value_kind {
                        Kind::Message(value_message) => {
                            type_name = Some(value_message.full_name().to_string());
                            nested_fields = describe_proto_fields(value_message, depth + 1, ancestors);
                        }
                        Kind::Enum(enum_desc) => {
                            type_name = Some(enum_desc.full_name().to_string());
                            enum_values = enum_desc.values().map(|value| value.name().to_string()).collect();
                        }
                        _ => {}
                    }
                }
            }
            Kind::Message(message) => {
                type_name = Some(message.full_name().to_string());
                nested_fields = describe_proto_fields(message, depth + 1, ancestors);
            }
            Kind::Enum(enum_desc) => {
                type_name = Some(enum_desc.full_name().to_string());
                enum_values = enum_desc.values().map(|value| value.name().to_string()).collect();
            }
            _ => {}
        }

        ProtoField {
            name: field.name().to_string(),
            json_name: field.json_name().to_string(),
            kind: proto_kind_name(&kind).to_string(),
            type_name,
            repeated: field.is_list(),
            map: is_map,
            required: field.is_required(),
            supports_presence: field.supports_presence(),
            oneof: field.containing_oneof().and_then(|oneof| {
                if oneof.fields().len() > 1 { Some(oneof.name().to_string()) } else { None }
            }),
            enum_values,
            fields: nested_fields,
            map_key_type,
            map_value_type,
        }
    }).collect();

    ancestors.pop();
    fields
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProtoService {
    pub name: String,
    pub methods: Vec<ProtoMethod>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProtoInfo {
    pub services: Vec<ProtoService>,
    pub message_count: usize,
    pub enum_count: usize,
    /// Portable compiled schema, including imported .proto dependencies.
    pub descriptor_set_base64: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GrpcOutput {
    pub elapsed_ms: u128,
    pub body: serde_json::Value,
    pub grpc_status: String,
    pub response_type: String,
    pub timing: GrpcTiming,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GrpcTiming {
    pub dns_lookup_ms: f64,
    pub connect_ms: f64,
    pub rpc_ms: f64,
    pub total_ms: f64,
    pub dns_performed: bool,
    pub resolved_addresses: Vec<String>,
    pub note: String,
}

#[tauri::command]
pub async fn inspect_proto(proto_source: String, include_dir: Option<String>) -> Result<ProtoInfo, String> {
    let (pool, descriptor_set) = compile_proto_with_descriptor_set(&proto_source, include_dir.as_deref())?;
    let services = pool.services().map(|service| {
        let methods = service.methods().map(|method| ProtoMethod {
            name: method.name().to_string(),
            full_name: format!("{}/{}", service.full_name(), method.name()),
            input_type: method.input().full_name().to_string(),
            output_type: method.output().full_name().to_string(),
            client_streaming: method.is_client_streaming(),
            server_streaming: method.is_server_streaming(),
            input_fields: describe_proto_fields(&method.input(), 0, &mut Vec::new()),
        }).collect();
        ProtoService { name: service.full_name().to_string(), methods }
    }).collect();

    Ok(ProtoInfo {
        services,
        message_count: pool.all_messages().count(),
        enum_count: pool.all_enums().count(),
        descriptor_set_base64: base64::engine::general_purpose::STANDARD.encode(descriptor_set),
    })
}

#[tauri::command]
pub async fn send_grpc(input: GrpcInput) -> Result<GrpcOutput, String> {
    let pool = if let Some(encoded) = input.descriptor_set_base64.as_deref().filter(|value| !value.trim().is_empty()) {
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(encoded)
            .map_err(|error| format!("Saved Proto descriptor bundle is invalid Base64: {error}"))?;
        DescriptorPool::decode(bytes.as_slice())
            .map_err(|error| format!("Saved Proto descriptor bundle could not be loaded: {error}"))?
    } else {
        compile_proto(&input.proto_source, input.include_dir.as_deref())?
    };
    let service = pool.get_service_by_name(&input.service)
        .ok_or_else(|| format!("Service '{}' was not found in the loaded Proto file.", input.service))?;
    let method = service.methods().find(|m| m.name() == input.method)
        .ok_or_else(|| format!("Method '{}' was not found in service '{}'.", input.method, input.service))?;

    let input_desc = method.input();
    let output_desc = method.output();
    let is_client_streaming = method.is_client_streaming();
    let is_server_streaming = method.is_server_streaming();

    let body_value: serde_json::Value = if input.body.trim().is_empty() {
        if is_client_streaming { serde_json::Value::Array(vec![]) } else { serde_json::Value::Object(Default::default()) }
    } else {
        serde_json::from_str(&input.body).map_err(|e| format!("Invalid request JSON: {e}"))?
    };

    let messages = parse_messages(&input_desc, body_value, is_client_streaming)?;
    let has_client_cert = input.client_cert_pem.as_ref().map(|v| !v.trim().is_empty()).unwrap_or(false);
    let has_client_key = input.client_key_pem.as_ref().map(|v| !v.trim().is_empty()).unwrap_or(false);
    let has_custom_ca = input.root_ca_pem.as_ref().map(|v| !v.trim().is_empty()).unwrap_or(false);
    let tls_required = input.tls.unwrap_or(false) || has_client_cert || has_client_key || has_custom_ca;
    let (scheme, host, port) = parse_grpc_endpoint(&input.endpoint, tls_required)?;
    let network_started = Instant::now();
    let dns_started = Instant::now();
    let dns_performed = host.parse::<IpAddr>().is_err();
    let resolved_addresses = if dns_performed {
        tokio::time::timeout(
            std::time::Duration::from_millis(input.timeout_ms.unwrap_or(30_000).clamp(250, 300_000)),
            lookup_host((host.as_str(), port)),
        ).await.ok().and_then(|result| result.ok())
            .map(|items| items.map(|address| address.to_string()).collect::<Vec<_>>())
            .unwrap_or_default()
    } else { Vec::new() };
    let dns_lookup_ms = if dns_performed { dns_started.elapsed().as_secs_f64() * 1000.0 } else { 0.0 };
    let authority_host = if host.contains(':') && !host.starts_with('[') { format!("[{host}]") } else { host.clone() };
    let authority = format!("{scheme}://{authority_host}:{port}");
    let mut endpoint = Endpoint::from_shared(authority)
        .map_err(|e| format!("Invalid gRPC endpoint: {e}"))?
        .timeout(std::time::Duration::from_millis(input.timeout_ms.unwrap_or(30_000)));

    if tls_required {
        let mut tls = ClientTlsConfig::new().domain_name(host.clone());
        if let Some(ca) = input.root_ca_pem.as_ref().filter(|v| !v.trim().is_empty()) {
            tls = tls.ca_certificate(tonic::transport::Certificate::from_pem(ca));
        }
        match (
            input.client_cert_pem.as_ref().filter(|v| !v.trim().is_empty()),
            input.client_key_pem.as_ref().filter(|v| !v.trim().is_empty()),
        ) {
            (Some(cert), Some(key)) => {
                tls = tls.identity(tonic::transport::Identity::from_pem(cert, key));
            }
            (None, None) => {}
            _ => return Err("Both client certificate and private key are required for gRPC mTLS.".into()),
        }
        endpoint = endpoint.tls_config(tls)
            .map_err(|e| format!("TLS configuration error: {e}"))?;
    }

    let connect_started = Instant::now();
    let channel: Channel = endpoint.connect().await
        .map_err(|e| format!("Could not connect to {host}:{port}: {e}"))?;
    let connect_ms = connect_started.elapsed().as_secs_f64() * 1000.0;

    let path = PathAndQuery::try_from(format!("/{}/{}", input.service, input.method))
        .map_err(|e| format!("Invalid gRPC method path: {e}"))?;

    let codec = DynamicCodec::new(input_desc.clone(), output_desc.clone());
    let mut grpc = tonic::client::Grpc::new(channel);
    grpc.ready().await.map_err(|e| format!("gRPC client is not ready: {e}"))?;

    let mut request_metadata = tonic::metadata::MetadataMap::new();
    for (key, value) in input.metadata.iter() {
        let k = tonic::metadata::MetadataKey::from_bytes(key.to_ascii_lowercase().as_bytes())
            .map_err(|e| format!("Invalid metadata key '{key}': {e}"))?;
        let v = tonic::metadata::MetadataValue::try_from(value.as_str())
            .map_err(|e| format!("Invalid metadata value for '{key}': {e}"))?;
        request_metadata.insert(k, v);
    }

    let rpc_started = Instant::now();
    let response_json;
    if is_client_streaming && is_server_streaming {
        let mut req = Request::new(tokio_stream::iter(messages));
        *req.metadata_mut() = request_metadata;
        let response = grpc.streaming(req, path, codec).await
            .map_err(|e| format!("gRPC bidirectional call failed [{}]: {}", e.code(), e.message()))?;
        response_json = collect_stream(response.into_inner()).await?;
    } else if is_client_streaming {
        let mut req = Request::new(tokio_stream::iter(messages));
        *req.metadata_mut() = request_metadata;
        let response = grpc.client_streaming(req, path, codec).await
            .map_err(|e| format!("gRPC client-streaming call failed [{}]: {}", e.code(), e.message()))?;
        response_json = serde_json::to_value(response.into_inner())
            .map_err(|e| format!("Could not serialize gRPC response: {e}"))?;
    } else {
        let message = messages.into_iter().next()
            .unwrap_or_else(|| DynamicMessage::new(input_desc.clone()));
        let mut req = Request::new(message);
        *req.metadata_mut() = request_metadata;

        if is_server_streaming {
            let response = grpc.server_streaming(req, path, codec).await
                .map_err(|e| format!("gRPC server-streaming call failed [{}]: {}", e.code(), e.message()))?;
            response_json = collect_stream(response.into_inner()).await?;
        } else {
            let response = grpc.unary(req, path, codec).await
                .map_err(|e| format!("gRPC unary call failed [{}]: {}", e.code(), e.message()))?;
            response_json = serde_json::to_value(response.into_inner())
                .map_err(|e| format!("Could not serialize gRPC response: {e}"))?;
        }
    }

    let rpc_ms = rpc_started.elapsed().as_secs_f64() * 1000.0;
    let total_ms = network_started.elapsed().as_secs_f64() * 1000.0;
    Ok(GrpcOutput {
        elapsed_ms: total_ms.round() as u128,
        body: response_json,
        grpc_status: "OK".to_string(),
        response_type: output_desc.full_name().to_string(),
        timing: GrpcTiming {
            dns_lookup_ms,
            connect_ms,
            rpc_ms,
            total_ms,
            dns_performed,
            resolved_addresses,
            note: "DNS is measured as a preflight lookup; Tonic performs its own resolver during channel establishment. Channel connect includes TCP and TLS negotiation. RPC round trip includes request transmission, server processing and response/stream consumption.".into(),
        },
    })
}

async fn collect_stream(mut stream: tonic::Streaming<DynamicMessage>) -> Result<serde_json::Value, String> {
    let mut items = Vec::new();
    while let Some(message) = stream.message().await.map_err(|e| {
        format!("gRPC stream failed [{}]: {}", e.code(), e.message())
    })? {
        items.push(serde_json::to_value(message).map_err(|e| e.to_string())?);
    }
    Ok(serde_json::Value::Array(items))
}

fn parse_messages(
    descriptor: &MessageDescriptor,
    value: serde_json::Value,
    client_streaming: bool
) -> Result<Vec<DynamicMessage>, String> {
    let values = if client_streaming {
        match value {
            serde_json::Value::Array(items) => items,
            serde_json::Value::Null => vec![],
            other => vec![other]
        }
    } else {
        vec![value]
    };

    values.into_iter().map(|value| {
        let json = serde_json::to_string(&value).map_err(|e| e.to_string())?;
        let mut de = serde_json::Deserializer::from_str(&json);
        descriptor.clone().deserialize(&mut de)
            .map_err(|e| format!("Request body does not match {}: {e}", descriptor.full_name()))
    }).collect()
}

fn parse_grpc_endpoint(endpoint: &str, tls_default: bool) -> Result<(String, String, u16), String> {
    let normalized = if tls_default && endpoint.starts_with("http://") {
        endpoint.replacen("http://", "https://", 1)
    } else if endpoint.starts_with("grpc://") {
        let scheme = if tls_default { "https://" } else { "http://" };
        format!("{scheme}{}", endpoint.trim_start_matches("grpc://"))
    } else if endpoint.starts_with("grpcs://") {
        format!("https://{}", endpoint.trim_start_matches("grpcs://"))
    } else if endpoint.contains("://") {
        endpoint.to_string()
    } else if tls_default {
        format!("https://{endpoint}")
    } else {
        format!("http://{endpoint}")
    };
    let parsed = url::Url::parse(&normalized).map_err(|e| format!("Invalid endpoint: {e}"))?;
    let tls = parsed.scheme() == "https" || parsed.scheme() == "grpcs";
    let host = parsed.host_str().ok_or("Endpoint has no hostname")?.to_string();
    let port = parsed.port().unwrap_or(if tls { 443 } else { 50051 });
    Ok((if tls { "https".to_string() } else { "http".to_string() }, host, port))
}

fn compile_proto_with_descriptor_set(
    source: &str,
    include_dir: Option<&str>,
) -> Result<(DescriptorPool, Vec<u8>), String> {
    if source.trim().is_empty() {
        return Err("No .proto source was provided.".to_string());
    }

    let temp_dir = tempfile::tempdir().map_err(|e| format!("Could not create temporary Proto workspace: {e}"))?;
    let proto_path: PathBuf;
    let mut includes: Vec<PathBuf> = Vec::new();

    let source_path = PathBuf::from(source);
    if source.contains('\n') || source.trim_start().starts_with("syntax") || source.contains("package ") {
        proto_path = temp_dir.path().join("imported.proto");
        std::fs::write(&proto_path, source).map_err(|e| format!("Could not write Proto source: {e}"))?;
        includes.push(temp_dir.path().to_path_buf());
    } else {
        proto_path = source_path.clone();
        if let Some(parent) = proto_path.parent() { includes.push(parent.to_path_buf()); }
    }

    if let Some(dir) = include_dir {
        let include = PathBuf::from(dir);
        if !includes.iter().any(|p| p == &include) { includes.push(include); }
    }

    let descriptors = protox::compile([proto_path.as_path()], includes)
        .map_err(|e| format!("Proto compilation failed: {e}"))?;
    let bytes = descriptors.encode_to_vec();
    let pool = DescriptorPool::decode(bytes.as_slice())
        .map_err(|e| format!("Could not load Proto descriptors: {e}"))?;
    Ok((pool, bytes))
}

fn compile_proto(source: &str, include_dir: Option<&str>) -> Result<DescriptorPool, String> {
    compile_proto_with_descriptor_set(source, include_dir).map(|(pool, _)| pool)
}

pub struct DynamicCodec {
    output: MessageDescriptor,
}
impl DynamicCodec {
    pub fn new(_input: MessageDescriptor, output: MessageDescriptor) -> Self {
        Self { output }
    }
}
impl Codec for DynamicCodec {
    type Encode = DynamicMessage;
    type Decode = DynamicMessage;
    type Encoder = DynamicEncoder;
    type Decoder = DynamicDecoder;
    fn encoder(&mut self) -> Self::Encoder { DynamicEncoder }
    fn decoder(&mut self) -> Self::Decoder { DynamicDecoder { desc: self.output.clone() } }
}
pub struct DynamicEncoder;
impl Encoder for DynamicEncoder {
    type Item = DynamicMessage;
    type Error = Status;
    fn encode(&mut self, item: Self::Item, dst: &mut EncodeBuf<'_>) -> Result<(), Self::Error> {
        let bytes = item.encode_to_vec();
        dst.put_slice(&bytes);
        Ok(())
    }
}
pub struct DynamicDecoder { desc: MessageDescriptor }
impl Decoder for DynamicDecoder {
    type Item = DynamicMessage;
    type Error = Status;
    fn decode(&mut self, src: &mut DecodeBuf<'_>) -> Result<Option<Self::Item>, Self::Error> {
        if src.remaining() == 0 { return Ok(None); }
        let bytes = src.copy_to_bytes(src.remaining());
        let message = DynamicMessage::decode(self.desc.clone(), bytes)
            .map_err(|e| Status::internal(format!("decode {}: {e}", self.desc.full_name())))?;
        Ok(Some(message))
    }
}


#[cfg(test)]
mod descriptor_bundle_tests {
    use super::*;

    #[test]
    fn descriptor_bundle_round_trips_with_imported_proto_files() {
        let include_dir = tempfile::tempdir().expect("temporary include directory");
        std::fs::write(
            include_dir.path().join("common.proto"),
            r#"syntax = "proto3";
package shared;
message Address { string city = 1; }
"#,
        ).expect("write imported proto");

        let source = r#"syntax = "proto3";
package wirebench.test;
import "common.proto";
message CreateRequest { shared.Address address = 1; }
message CreateResponse { string id = 1; }
service DemoService { rpc Create(CreateRequest) returns (CreateResponse); }
"#;

        let (original, bytes) = compile_proto_with_descriptor_set(
            source,
            Some(include_dir.path().to_str().expect("include path")),
        ).expect("compile source and import");

        let restored = DescriptorPool::decode(bytes.as_slice())
            .expect("decode portable descriptor set");

        assert_eq!(original.services().count(), 1);
        assert_eq!(restored.services().count(), 1);
        assert!(restored.all_messages().any(|message| message.full_name() == "shared.Address"));
        assert!(restored.all_messages().any(|message| message.full_name() == "wirebench.test.CreateRequest"));
    }
}
