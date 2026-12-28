# Wirebench Architecture

Wirebench is a native desktop application built around Tauri 2.

## High-level design

```text
React + TypeScript
  ├─ Workspace, tabs, collections and history
  ├─ Environment profiles and request editor
  ├─ Import/export adapters
  ├─ Protocol-specific panels
  └─ UI preferences
       │ Tauri command/event bridge
       ▼
Rust application core
  ├─ HTTP client (Reqwest)
  ├─ gRPC client (Tonic / Prost / Protox / reflection client)
  ├─ MQTT client (rumqttc)
  ├─ WebSocket client (Tokio Tungstenite)
  ├─ SSE stream reader
  ├─ TCP / UDP sockets (Tokio)
  ├─ OAuth 2.0 flows
  ├─ OS credential store (keyring)
  ├─ Rhai script runtime
  └─ bounded HTTP load-test workers
```

## UI and state

- React owns presentation state and request editing.
- Tauri commands perform native network operations.
- Long-running protocol sessions emit events to the UI.
- Workspace snapshots and request collections are stored locally.
- Draft tabs are persisted with a debounce; committed collection changes are persisted immediately.
- OS credentials are stored through the platform credential manager and are not part of collection exports.

## Native boundary

Network operations that need access to raw sockets, native TLS identity material, protocol streaming or OS credentials are implemented in Rust rather than delegated to browser APIs.

## Release considerations

- Keep the Tauri application identifier stable when preserving an existing local WebView profile is required.
- Do not log access tokens, passwords, private keys or full production payloads.
- Validate cancellation, reconnect and timeout behavior when changing long-running protocol code.
