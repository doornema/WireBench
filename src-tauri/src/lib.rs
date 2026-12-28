mod grpc;
mod http_client;
mod protocol_engine;
mod advanced;
mod connection;

use grpc::{inspect_proto, send_grpc};
use http_client::send_http;
use connection::test_connection;
use advanced::{
    grpc_reflect_discover, grpc_reflect_call, run_test_script, run_load_test,
    vault_set, vault_get, vault_delete, vault_resolve_text,
    oauth_prepare_pkce, oauth_exchange_code, oauth_client_credentials, oauth_refresh,
};
use protocol_engine::{
    mqtt_connect, mqtt_publish, mqtt_subscribe, mqtt5_connect, mqtt5_publish, mqtt5_subscribe, protocol_session_stop,
    socket_connect, socket_send, sse_start, websocket_connect, websocket_send, ProtocolState,
};

#[tauri::command]
async fn app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
async fn write_export_file(path: String, contents: String) -> Result<(), String> {
    let mut target = std::path::PathBuf::from(&path);
    match target.extension().and_then(|ext| ext.to_str()) {
        None => { target.set_extension("json"); }
        Some(extension) if extension.eq_ignore_ascii_case("json") => {}
        _ => return Err("Wirebench exports must use a .json file extension".into()),
    }
    if contents.len() > 64 * 1024 * 1024 {
        return Err("Export file exceeds the 64 MB safety limit".into());
    }
    tokio::task::spawn_blocking(move || std::fs::write(&target, contents)
        .map_err(|e| format!("Could not save export file: {e}")))
        .await.map_err(|e| format!("Export writer task failed: {e}"))?
}

pub fn run() {
    // Use one explicit Rustls crypto provider across Tonic, MQTT and raw TCP TLS.
    // This avoids provider auto-selection ambiguity when multiple TLS crates share Rustls.
    #[allow(deprecated)]
    let _ = tokio_rustls::rustls::crypto::ring::default_provider().install_default();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(ProtocolState::default())
        .invoke_handler(tauri::generate_handler![
            app_version,
            write_export_file,
            send_http,
            test_connection,
            inspect_proto,
            send_grpc,
            mqtt_connect,
            mqtt_publish,
            mqtt_subscribe,
            mqtt5_connect,
            mqtt5_publish,
            mqtt5_subscribe,
            websocket_connect,
            websocket_send,
            sse_start,
            socket_connect,
            socket_send,
            protocol_session_stop,
            grpc_reflect_discover,
            grpc_reflect_call,
            run_test_script,
            run_load_test,
            vault_set,
            vault_get,
            vault_delete,
            vault_resolve_text,
            oauth_prepare_pkce,
            oauth_exchange_code,
            oauth_client_credentials,
            oauth_refresh
        ])
        .run(tauri::generate_context!())
        .expect("error while running Wirebench");
}
