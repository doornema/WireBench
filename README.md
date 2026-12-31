# Wirebench Desktop 1.1.4

A cross-platform multi-protocol engineering workbench built with **Tauri 2 + Rust + React + TypeScript**.

**Brand:** Wirebench  
**Tagline:** One Workbench. Every Protocol.  
**Product category:** Protocol Engineering Workbench

## 1.1.4 smoother tab reordering

Tab movement uses retargetable Web Animations rather than repeatedly restarting a short CSS transition. Pointer movement is coalesced to one reorder per display frame, the final drop target is flushed on release, and in-flight animations are cancelled safely when reduced motion is enabled. The 340ms easing is designed to feel closer to browser tab movement without stacking competing transitions.

## 1.1.3 Proto persistence and interface refinement

- Imported `.proto` files are compiled into portable descriptor bundles, including transitive imported definitions. Saved gRPC methods remain available after the original file or import directory is removed.
- gRPC method schemas and per-method request bodies restore immediately when a saved workspace starts.
- Native backup stores Proto descriptor bundles once and restores them into requests and open tabs.
- Tab reordering uses FLIP layout animation for smooth movement, with reduced-motion support.
- Settings scrolling is constrained to its own panel and uses scale-aware responsive controls and a consistent scrollbar.
- REST Auth has been redesigned with consistent credential cards, labelled inputs, token visibility control and light/RTL styling.
- Added a Rust regression test for imported Proto descriptor bundle round-tripping; GitHub CI now runs `cargo test`.

## 1.1.0 diagnostics, environments and workspace UX

- HTTP request timing trace now measures initial-host DNS lookup, request-to-response-headers, response-body download and total elapsed time. The request-to-headers phase intentionally combines connection establishment, TLS negotiation, upload, redirects and server TTFB because Reqwest does not expose those internal sub-phases independently.
- Imported-Proto gRPC and Server Reflection calls expose DNS preflight, channel connection and RPC round-trip timing. DNS is reported as a diagnostic preflight; the gRPC transport performs its own resolver when opening the channel.
- Added protocol connection probes for HTTP/REST, GraphQL, SOAP, SSE, gRPC/HTTP2, MQTT 3.1.1, MQTT 5, WebSocket, TCP/TLS and UDP. UDP is explicitly reported as unverified because UDP has no handshake.
- gRPC request bodies are retained per service/method within each request tab, so switching methods and returning to a previous method restores its edited values.
- Added Duplicate Tab action.
- Export now opens a native Save dialog so the user chooses the destination folder and filename.
- Added a dedicated Environments manager with field and JSON editing, profile switching, variable filtering, rename and delete.
- Expanded appearance preferences with System, Dark, Light, Midnight and Nord themes, accent colors, compact/comfortable density and reduced motion.

## 1.0.9 Params editor fix

- Query parameter rows now use a stable row identity (`query-param-{index}`) rather than including the editable parameter name in the React key. Typing in the Key field no longer remounts the row or drops focus.
- Reviewed the other dynamic editor lists for keys derived from user-editable values.

## 1.0.8 schema-driven gRPC request builder

- Importing a `.proto` file now extracts each RPC method's input message schema from the compiled descriptor.
- The gRPC Body tab opens in Form mode and generates controls for scalar fields, booleans, enums, nested messages, repeated fields, maps and `oneof` fields.
- Client-streaming and bidirectional methods get an editor for adding/removing multiple request messages.
- Required proto2 fields and conflicting `oneof` selections are validated before sending.
- JSON mode remains available for advanced editing and unsupported/recursive message shapes.
- The generated form and JSON editor edit the same request body, so switching modes does not lose values.
- Added `examples/grpc-form-demo.proto` to demonstrate nested messages, repeated values, maps, enums, optional fields and `oneof`.

**Proto3 note:** Proto3 does not have schema-level `required` fields. Wirebench displays every declared input field, but only marks fields as required when the descriptor explicitly defines them as required (for example, in proto2). Application-specific required rules cannot be inferred from a `.proto` schema unless they are represented through supported validation annotations or custom rules.

## 1.0.7 GitHub and tab interaction update

- Replaced tab HTML drag-and-drop with a pointer-driven drag handle designed to work reliably inside the Tauri WebView.
- Added before/after drop positioning, drag/drop visual feedback, pointer-cancel cleanup, and keyboard reordering with Alt + Left/Right.
- Added public-repository governance files, issue templates, contribution and security policies, CI and tag-based Windows release workflows.
- Added MIT license metadata and synchronized frontend, Cargo and Tauri versions.

## 1.0.6 brand and identity update

- Rebranded the desktop product, installer display name, window title, website metadata, in-app wordmark, app icon, package name and Rust crate to Wirebench.
- Added the Wirebench wire-mark as the application icon, Windows ICO, macOS ICNS, Linux PNG and in-app SVG mark.
- New native collection backups use the `wirebench-collection` format and `wirebench.native.json` filename. The importer continues to accept the previous `protopilot-collection` backups.
- Existing local storage keys and the Tauri application identifier are intentionally retained to preserve the previous ProtoPilot installation's workspace data and app identity.
- OS credential reads migrate secrets from the previous ProtoPilot credential namespace to the Wirebench namespace on first access, with a legacy fallback if migration cannot be written.

## Upgrade and data compatibility

This release is the rebranded continuation of ProtoPilot. Existing local workspace, history, environment and preference storage keys are intentionally retained so an upgrade does not start with an empty workspace. Existing ProtoPilot Native backup files (`protopilot-collection`) remain importable; new backups are exported as `wirebench-collection`.

The Tauri application identifier remains `dev.protopilot.desktop` intentionally. Keeping the same identifier preserves the stable application identity and the existing WebView profile/data namespace. The displayed product name, package name, Rust crate name, window title, icons and exported filenames are Wirebench.

**Windows upgrade recommendation:** close ProtoPilot, make a Wirebench Native backup, then run the Wirebench installer without first uninstalling ProtoPilot. The stable application identifier and retained local storage keys are intended to preserve the existing profile. Keep the backup until you have confirmed your workspaces and secrets are available in Wirebench.

The OS credential vault now uses the Wirebench service namespace. On first read, a secret stored by ProtoPilot is copied to the Wirebench namespace on a best-effort basis, while the old value remains available as a fallback. Saving new secrets writes to the Wirebench namespace. Deleting a secret clears both namespaces.

This release retains the multi-protocol features from the previous release: MQTT 5, MQTT over WebSocket, gRPC Server Reflection, GraphQL subscriptions, OAuth 2.0 PKCE/client credentials, OS credential vault integration, mTLS, TCP/TLS, SSE reconnection, WSDL operation import, Rhai test scripts, multiple environments, and bounded HTTP load testing.

---

## 1.0.5 TypeScript build fix

- Explicitly typed imported workspace tabs as `ApiRequest[]` and the mapping callback to prevent implicit `any` under strict TypeScript settings.
- Synchronized frontend, Cargo and Tauri version metadata.

## 1.0.3 Rust compile fixes

- MQTT 5 now matches packets through the public `rumqttc::v5::Incoming` alias instead of the private `Packet` import.
- MQTT 3.1.1 and MQTT 5 transport configuration match arms now consistently return `()`.
- MQTT 5 topic and payload `Bytes` are converted to UTF-8 strings before building event JSON.
- Load-test percentile metrics are explicitly converted to the `f64` fields exposed by the UI.
- OAuth token serialization is constrained to `BasicTokenType`, whose `AsRef<str>` implementation is available in oauth2 5.x.
- Raw TCP TLS now uses Rustls `ClientConfig::builder_with_provider` with the already-installed process provider and explicit safe protocol versions.
- The intentional Ring provider installation is locally annotated to suppress the upstream deprecation warning without suppressing warnings globally.

## 1.0.2 build fixes

- Fixed missing commas between `tokio::select!` branches in the WebSocket and TCP receive loops. The same branch formatting was normalized across MQTT, MQTT 5, SSE, TCP and UDP loops.
- Corrected gRPC TLS activation so a custom CA, client certificate, or client key consistently activates TLS; incomplete mTLS pairs return an explicit validation error.
- Unified MQTT, Tonic and raw TCP TLS on the Rustls Ring crypto provider to avoid runtime provider auto-selection ambiguity.
- Empty optional TCP certificate fields no longer accidentally trigger the certificate-without-TLS validation path.

## 1.0.4 workspace and UX improvements

- Replaced single-request view with multiple persistent tabs. Tabs can be opened, switched, closed and drag-reordered. Unsaved tabs are retained locally and closing an unsaved tab asks for confirmation.
- Added independent named workspaces. The workspace selector opens a manager for creating, switching, renaming and deleting workspaces.
- Added collection folders, request rename, duplicate, delete, move-to-folder and drag-reorder operations. Requests can be dropped on a folder or on the collection root.
- Added an export-format dialog for Postman Collection 2.1, Hoppscotch, OpenAPI 3.1 and Wirebench Native JSON. Native export preserves protocols, folders, request scripts, open draft tabs and the active tab; importing a native backup remaps IDs so it can be merged into another workspace.
- Added debounced workspace persistence (650 ms after edits stop), plus a synchronous pagehide/beforeunload flush. Saved requests and open draft tabs survive application restarts without writing to local storage on every keystroke.
- Persisted non-secret application settings. Tokens/passwords/private keys are intentionally not written to local storage; use the OS Secret Vault for secrets.
- Reworked zoom from layout zoom to a compensated transform surface, removed the fixed 1100 px body minimum, and made request controls and editor sections responsive/scrollable at different scales.

## 1. Windows prerequisites

Install these tools before building:

1. Windows 10/11 x64.
2. Node.js 20+ or Bun 1.1+.
3. Rustup + the `stable-x86_64-pc-windows-msvc` toolchain.
4. Visual Studio 2022/2026 Build Tools with **Desktop development with C++**.
5. WebView2 Runtime.

### 1.1 Visual C++ Build Tools (required)

Download: https://visualstudio.microsoft.com/visual-cpp-build-tools/

In Visual Studio Installer, select the workload:

**Desktop development with C++**

Required individual components:
- MSVC x64/x86 C++ build tools (v143 or the current Visual Studio toolset)
- Windows 10 SDK or Windows 11 SDK
- C++ Build Tools core features

`link.exe` and `cl.exe` are supplied by this workload. VS Code alone does not provide them.

After installation, open **Developer PowerShell for Visual Studio** (the same installation instance that contains Build Tools). Verify:

```powershell
where.exe cl
where.exe link
```

Both commands must print a path under the Visual Studio installation directory. The install drive can be E: or another drive; that is supported.

If you installed Build Tools to a non-default drive, you can discover and load its Developer Shell:

```powershell
$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
$vsPath = & $vswhere -latest -products * -property installationPath
$devShell = Join-Path $vsPath "Common7\Tools\Launch-VsDevShell.ps1"
& $devShell -Arch amd64 -HostArch amd64
where.exe cl
where.exe link
```

If the C++ component is missing, this query returns no installation path:

```powershell
& $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
```

Return to Visual Studio Installer → Modify → Individual Components and install the MSVC x64/x86 component.

### 1.1.1 Application icon files

The repository includes the Wirebench wire-mark (`public/wirebench-mark.svg`) and platform app icons in `src-tauri/icons/`, including `icon.ico` plus PNG and ICNS variants. The Tauri bundle configuration references these files. If you see `src-tauri/icons/icon.ico not found`, the project was not fully extracted or the icon assets were removed. Verify:

```powershell
Test-Path .\\src-tauri\\icons\\icon.ico
```

This must return `True`.

The `package.metadata does not exist` line printed by Tauri build is informational in this context; it is not the fatal error in the reported log. The fatal error was the missing Windows icon.

### 1.2 Rustup mirror configuration

If `static.rust-lang.org` is unreachable on your network, set the following variables **before** installing/updating the Rust toolchain. These are the mirror settings used successfully for this project:

```powershell
$env:RUSTUP_DIST_SERVER = "https://rsproxy.cn"
$env:RUSTUP_UPDATE_ROOT = "https://rsproxy.cn/rustup"
```

Install Rustup if it is not already installed:

```powershell
winget install Rustlang.Rustup
```

Install the minimal MSVC toolchain and set it as default:

```powershell
rustup toolchain install stable-x86_64-pc-windows-msvc --profile minimal
rustup default stable-x86_64-pc-windows-msvc
```

Verify:

```powershell
rustc --version
cargo --version
rustup show
```

The `stable-x86_64-pc-windows-msvc` toolchain must be listed as the active default.

**Important:** The two `$env:` mirror variables apply only to the current PowerShell session. Set them again in a new terminal before a later Rustup install/update, or add them to your user environment variables if you want them to persist. They are not required for ordinary Cargo builds after the toolchain is installed.

### 1.3 Linux build prerequisites

For Linux builds, install the Tauri system dependencies for your distribution. Debian/Ubuntu typically needs WebKitGTK and the Secret Service development package for the Linux keyring backend:

```bash
sudo apt update
sudo apt install build-essential curl wget file libssl-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libwebkit2gtk-4.1-dev libsecret-1-dev
```

Official guide: https://v2.tauri.app/start/prerequisites/

---

## 2. Install JavaScript dependencies

Open **Developer PowerShell for Visual Studio** on Windows, navigate to the project root, and run either Bun or npm.

With Bun:

```powershell
bun install
```

With npm:

```powershell
npm install
```

---

## 2.1 Windows build preflight

Run this from PowerShell at the project root:

```powershell
.\\scripts\\check-windows-build.ps1
```

It checks the app icon, Visual Studio MSVC component, Rust, Bun, and whether `cl.exe`, `link.exe` and `rc.exe` are visible in the current terminal.

## 3. Run in development mode

```powershell
bun run tauri:dev
```

Or:

```powershell
npm run tauri:dev
```

The Vite development server starts at `http://127.0.0.1:1420`.

---

## 3.1 Application icons

The repository includes generated application icons in `src-tauri/icons/`, including the multi-resolution Windows `icon.ico`. The Tauri bundle configuration references these assets for Windows, macOS and Linux packaging. If you replace the app icon, regenerate the platform assets and keep the paths in `src-tauri/tauri.conf.json` in sync.

## 4. Build Windows installers

```powershell
bun run tauri:build
```

Or:

```powershell
npm run tauri:build
```

The Rust release profile uses optimized release code generation, thin LTO, one codegen unit and symbol stripping to reduce release output while retaining native performance.

Installer artifacts use the **Wirebench** product name and are created under the Cargo target directory:

- `src-tauri/target/release/bundle/nsis/` — NSIS setup executable
- `src-tauri/target/release/bundle/msi/` — MSI installer

The target directory may be configured elsewhere by Cargo.

### Portable build

The normal Tauri Windows targets are installers. A portable package requires the executable and its supporting runtime files; WebView2 must be present on the target machine. A self-contained fixed WebView2 runtime substantially increases distribution size and is not bundled by this configuration.

---

## 5. Cross-platform builds

Build on each target OS for the most reliable release:

- Windows: NSIS `.exe` and MSI `.msi`
- macOS: `.app` / `.dmg`
- Linux: AppImage / deb / rpm (configure bundle targets for the target distribution)

Windows MSI is built on Windows. Official guide: https://v2.tauri.app/distribute/

---

# Implemented modules

## Connection testing and request timing

- Use **Test connection** beside the protocol selector to check the selected endpoint before sending a real request.
- HTTP-family probes report DNS preflight and HTTP response status; GraphQL sends a harmless `{ __typename }` query, SSE checks `text/event-stream`, and SOAP uses a safe HEAD probe.
- gRPC checks channel readiness/HTTP2 transport without invoking an application RPC.
- WebSocket performs an Upgrade handshake; MQTT 3.1.1/5 performs CONNECT/CONNACK; TCP can test TCP and TLS/mTLS; UDP is marked **unverified** because UDP has no handshake and a remote reply is required to prove reachability.
- Click the elapsed time in the response metrics to open the timing trace.

HTTP trace phases:
- DNS preflight for the initial hostname
- Request to response headers (TCP connection, TLS negotiation, request upload, redirects and server time-to-first-byte combined)
- Response body download
- Total elapsed time and resolved IP addresses

Reqwest does not expose TCP connect, TLS handshake and TTFB as separate timings for the same pooled request, so Wirebench deliberately groups them rather than reporting guessed values. gRPC traces show DNS preflight, channel connection and RPC round trip. The gRPC transport performs its own hostname resolution when it connects, so the DNS phase is diagnostic.

## Environments and export destinations

The **Environments** sidebar provides named profiles, variable filtering, editable key/value fields with string/number/boolean/JSON types, and a raw JSON editor. Profiles persist locally and can be included in a Wirebench Native export. Export opens a native Save dialog so you choose the destination folder and filename.

## HTTP / REST

- GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS
- Query parameter grid and URL synchronization
- Custom headers, body, timeout, redirect handling
- Response status, headers, body, elapsed time and size
- HTTP/1.1 and HTTP/2 negotiation through Reqwest
- TLS verification and custom Root CA
- Client certificate + private key (mTLS)
- Basic, Bearer, API Key and OAuth2 Bearer header injection

## GraphQL

- Query and Mutation over HTTP
- JSON variables can be included in the request body
- GraphQL subscriptions over `graphql-transport-ws`
- `connection_init`, `connection_ack`, `subscribe`, `next`, `complete`
- GraphQL WebSocket ping/pong message handling

For a subscription, select GraphQL, enter a `ws://` or `wss://` endpoint (or an HTTP(S) URL which is converted to WS(S)), put the subscription document in Body, and click **Start GraphQL Subscription**. The client waits for `connection_ack` before sending the subscription operation.

## SOAP / WSDL

- SOAP 1.1 and SOAP 1.2 over HTTP
- Raw XML envelope editing
- SOAPAction header support
- WSDL 1.1 import
- Discovers SOAP binding operations and endpoint address
- Creates a starter SOAP envelope for every discovered operation

WSDL import creates operation request templates. It does not fully synthesize nested XSD request payloads; edit the generated XML envelope to match the service schema.

## gRPC

Imported Proto files and supported Server Reflection descriptors generate schema-driven request forms. See [`docs/GRPC_REQUEST_FORMS.md`](docs/GRPC_REQUEST_FORMS.md) for field types, streaming requests, validation and JSON mode.


- `.proto` runtime compilation through Protox
- Service, method, input and output type discovery
- Unary, client-streaming, server-streaming and bidirectional streaming using imported Proto descriptors
- Request JSON and metadata
- TLS, custom CA and mTLS identity for imported-Proto calls
- Server Reflection discovery using the gRPC reflection service
- Dynamic invocation through Server Reflection, including unary and server-streaming responses

Server Reflection must be enabled by the target gRPC server. Some reflection servers expose only selected descriptors. The reflection-based mode uses the server's advertised TLS endpoint and system trust; custom mTLS identity is currently available in imported-Proto mode.

## MQTT 3.1.1 and MQTT 5.0

- TCP, TLS, WebSocket and secure WebSocket transports
- Client ID, username/password and keep-alive
- Publish and Subscribe
- QoS 0, 1 and 2
- Retain flag and topic wildcards
- Text and Hex payloads
- MQTT 5 publish properties: content type, payload format indicator and message expiry
- Incoming message event log

MQTT 5.0 supports the main publish/subscribe workflow. Advanced MQTT 5 features such as shared-subscription management, full CONNECT/WILL property editor, user properties and broker administration are not yet exposed in the UI.

## WebSocket

- `ws://` and `wss://`
- Custom headers and WebSocket subprotocol
- Text and binary messages
- Hex payload input/output
- Ping/Pong control frame handling
- Connection and close event log
- GraphQL `graphql-transport-ws` subscriptions

## SSE

- Server-Sent Events stream
- Event, ID and multiline data parsing
- `Last-Event-ID`
- Automatic reconnect
- Exponential backoff with a configurable upper bound
- `retry:` field support

## TCP / UDP

- TCP connect, send and receive
- TCP TLS with system roots or custom Root CA
- TCP mutual TLS with client certificate/private key
- Server name override for TLS SNI
- UDP datagram send/receive
- Text and Hex payload handling

UDP is raw UDP; DTLS is not included in this release.

## OAuth 2.0

- Authorization Code + PKCE
- Built-in localhost callback listener
- CSRF `state` validation before code exchange
- Client Credentials grant
- Refresh Token exchange
- Access token and refresh token integration with Bearer authentication
- Tokens can be saved in the OS credential vault

For Authorization Code + PKCE, register the exact redirect URI shown in the UI with your identity provider, e.g. `http://127.0.0.1:53682/callback`. The callback listener is local-only and waits up to five minutes for the provider redirect.

Implicit grant and Resource Owner Password Credentials are intentionally not implemented because they are deprecated or unsuitable for modern native clients.

## OS Secret Vault

- Uses the native operating-system credential store (Windows Credential Manager, macOS Keychain, Linux Secret Service)
- Save, load and delete named secrets
- Reference a secret with `{{secret:secret.name}}` in URL, headers, body, MQTT credentials, WebSocket and other supported request inputs
- Secret placeholders remain in request collections; values are resolved locally at runtime

The UI receives resolved values in process memory when preparing a request. Do not share screen captures or diagnostic logs containing sensitive values.

## Environments

- Multiple named environment profiles
- JSON variables per environment
- Switch active environment from the top toolbar
- `{{variableName}}` interpolation in request URL, headers, body and protocol fields
- Environment changes persist locally
- Pre-request scripts can set values using `set_env("name", "value")`

## Test scripts and assertions

Pre-request and post-response scripts run in the embedded **Rhai** scripting engine.

Available variables:
- `request` — request metadata map
- `response` — response status, headers, body and timing map (empty before request)
- `env` — active environment map

Example post-response assertion:

```rhai
assert_eq(response["status"], 200);
assert_true(response["elapsedMs"] <= 1500);

set_env("lastRequestId", "smoke-test-01");
```

Execution is sandboxed with operation, call-depth, variable, string, array and map limits. Scripts do not receive filesystem or process APIs.

Scripts are stored with the request when the request is saved. They currently run automatically for HTTP and gRPC requests.

## HTTP load testing

- Concurrent HTTP workers (1–100)
- Duration bounded to 1–120 seconds
- Shared connection pool
- Total, successful and failed request counts
- Requests per second
- Average, min and max latency
- p50, p90, p95 and p99 latency (calculated from a bounded sample of up to 100,000 observations to keep memory use controlled)
- Status-code distribution

Load testing generates real traffic. Only run it against systems you own or are explicitly authorized to test. The app applies upper bounds to concurrency and duration, but the operator remains responsible for target capacity and authorization.

## Import / Export

- Postman Collection v2.1 JSON
- Hoppscotch common JSON collection exports
- OpenAPI / Swagger JSON importer
- WSDL 1.1 SOAP operation importer
- Postman Collection export

Not all vendor-specific authentication, scripts or advanced collection metadata are mapped during import. Inspect imported requests before sending them.

## Appearance and language

Settings:
- English / Persian
- LTR / RTL layout
- Dark / Light theme
- Interface zoom 80%–125%
- Settings persist locally

URLs, code, JSON, XML and protocol identifiers remain LTR for readability in Persian mode.

---

# Architecture

```text
React + TypeScript UI
  ├─ Request workspace / Collections / History
  ├─ Environment profiles / Secret references
  ├─ HTTP, GraphQL, SOAP and WSDL importer
  ├─ gRPC Proto + Server Reflection explorer
  ├─ MQTT 3.1.1 / MQTT 5
  ├─ WebSocket / GraphQL WS / SSE
  ├─ TCP / TLS / UDP
  ├─ OAuth2 and local credential vault
  ├─ Rhai scripts / assertions
  └─ bounded HTTP load testing
       │ Tauri IPC
       ▼
Rust core
  ├─ Reqwest HTTP engine
  ├─ Tonic + Prost + Protox gRPC engine
  ├─ Granc Core reflection client
  ├─ rumqttc MQTT engine
  ├─ Tokio Tungstenite WebSocket engine
  ├─ Tokio TCP/UDP + Rustls TLS
  ├─ OAuth2 client
  ├─ Rhai sandbox
  ├─ OS Keyring
  └─ Tokio load-test workers
```

---

# Security and limitations

- Requests are sent from the local machine.
- TLS verification is enabled by default. Do not disable it except for controlled development endpoints.
- mTLS private keys should not be copied into collections or source control.
- The OS vault is used for named secrets, but ordinary request headers/bodies imported from third-party collections may still contain plaintext credentials. Review imported collections.
- Secret resolution passes the value through application memory to the native request command; it is not written back into the collection.
- OAuth callback listens only on loopback and uses a state check.
- Load test concurrency and duration are capped.
- Imported scripts are not executed automatically; only explicitly authored Rhai scripts run.
- Server Reflection must be enabled by the gRPC server.
- MQTT 5 advanced property editing and some broker-specific features are not exposed yet.
- WSDL import generates operation templates; complex XSD request bodies may need manual editing.
- UDP DTLS is not implemented.
- gRPC reflection mTLS custom identity is not yet exposed.

## Build validation status

This archive is a source release. It has not been compiled on the user's Windows machine from this environment. Build it on the target OS and run functional checks against test services before distributing it as a production binary.


---

## Public repository

Wirebench is prepared for publication as a public GitHub repository.

### Repository contents

- Application source: `src/` and `src-tauri/`
- Example files: `examples/`
- Build preflight and release verification scripts: `scripts/`
- GitHub Actions: `.github/workflows/`
- Issue forms, pull-request template, contribution guide and security policy
- MIT license

### Requirements

- Windows 10/11 x64 for the currently maintained desktop release workflow
- Bun 1.1+ (the project has been developed with Bun 1.4.x)
- Rust stable with `x86_64-pc-windows-msvc`
- Visual Studio Build Tools with **Desktop development with C++**
- WebView2 Runtime

The Rustup mirror settings used on networks where the official Rust distribution host is unreachable:

```powershell
$env:RUSTUP_DIST_SERVER = "https://rsproxy.cn"
$env:RUSTUP_UPDATE_ROOT = "https://rsproxy.cn/rustup"
```

Install dependencies and generate/update the Bun lockfile:

```powershell
bun install
```

Commit the generated `bun.lock` to the repository. The lockfile is intentionally not ignored. Run `cargo check --manifest-path .\\src-tauri\\Cargo.toml
cargo test --manifest-path .\\src-tauri\\Cargo.toml` once to generate `src-tauri/Cargo.lock`, then commit that lockfile too. Both lockfiles should be committed for reproducible public releases.

### Local development

```powershell
bun run tauri:dev
```

### Validate before submitting

```powershell
bun run typecheck
bun run build
cargo check --manifest-path .\src-tauri\Cargo.toml
```

To build Windows installers:

```powershell
bun run tauri:build
```

### Publish to GitHub

Create an empty public repository named `wirebench` under your GitHub account. Do not initialize it with an extra README, license or `.gitignore` because those files are already included here.

From the extracted project root:

```powershell
bun install
cargo check --manifest-path .\\src-tauri\\Cargo.toml
cargo test --manifest-path .\\src-tauri\\Cargo.toml
git init
git branch -M main
git add .
git status
git commit -m "Wirebench 1.1.0: diagnostics and environment manager"
git remote add origin https://github.com/YOUR-ACCOUNT/wirebench.git
git push -u origin main
```

Replace `YOUR-ACCOUNT` with the actual GitHub username or organization.

After CI passes, publish a versioned release:

```powershell
git tag v1.1.0
git push origin v1.1.0
```

The `Release` GitHub Actions workflow builds the Windows NSIS and MSI packages and attaches them to the GitHub Release. The workflow uses the repository's built-in `GITHUB_TOKEN`; no personal access token needs to be added.

### Continuous integration

Pull requests and pushes to `main` run on Windows, macOS and Ubuntu:
- Bun dependency installation
- TypeScript typecheck and Vite production build
- Rust `cargo check` for the host platform

Pushing a `v*` tag triggers a Windows release build and publishes the generated installer files.

### Data compatibility

The Tauri application identifier remains `dev.protopilot.desktop` to preserve the existing ProtoPilot WebView profile and local data. This is intentional and should not be changed casually in a future release. The visible product name, package name and Rust crate are Wirebench.

### License

The repository includes the MIT License. Confirm that you own or have permission to publish every source file and dependency-derived asset under this license before making the repository public. If you prefer a different license, replace `LICENSE` and synchronize the `license` fields in `package.json` and `src-tauri/Cargo.toml` before publishing.

### Current release validation

The source archive is prepared for GitHub publication, but a successful native Windows build must still be confirmed by CI or on a Windows machine. Do not publish a release tag until the CI workflow is green and the produced installers have been smoke-tested.


## 1.1.2 connection test compiler fix

- Fixed Rust ownership error in DNS lookup by passing an owned hostname to Tokio's resolver.
- Removed unused imports and renamed the unused HEAD fallback error binding.

## HTTP request body modes

REST requests support **None**, **Raw**, **x-www-form-urlencoded** and **multipart/form-data**. Multipart supports text fields, file uploads, repeated field names, editable filenames, automatic or manual MIME types and streamed file reads. Postman `formdata` and `urlencoded` collections are imported and exported; OpenAPI multipart/urlencoded schemas are also imported and exported. See [`docs/HTTP_BODY_MODES.md`](docs/HTTP_BODY_MODES.md) for details and limitations.


## gRPC Proto portability (1.1.3)

When a `.proto` file is imported, Wirebench stores both its source and a compiled, portable `FileDescriptorSet` containing imported definitions. gRPC calls use the embedded descriptor set, so the original Proto file and import directory are not required after import. Native backups include a `protoBundles` manifest and restore it into the requests and open tabs on import.
