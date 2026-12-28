# Changelog

## [1.1.0] - 2026-12-28

### Added
- HTTP timing trace with DNS preflight, request-to-headers, content download and total duration.
- gRPC timing trace for DNS preflight, channel connect and RPC round trip, including Server Reflection calls.
- Protocol connection test for HTTP-family endpoints, gRPC, MQTT 3.1.1/5, WebSocket, TCP/TLS and UDP (explicitly unverified without a UDP response).
- Native Save dialog for choosing the export folder and filename.
- Dedicated Environment manager with Fields and JSON modes, filtering and profile management.
- Duplicate Tab action.
- Additional themes, accent colors, interface density and reduced-motion preference.

### Fixed
- Preserve gRPC request body values independently for each selected service/method when switching methods.


## [1.0.9] - 2026-12-28

### Fixed
- Fixed Params input focus loss by giving query-parameter rows stable React keys that do not change while editing the parameter name.
- Audited other dynamic lists in the request editor; their keys are based on stable IDs, static schema paths or array positions rather than edited field text.


## [1.0.8] - 2026-12-28

### Added
- Generate gRPC request forms from imported Proto input message descriptors.
- Support scalar, boolean, enum, nested message, repeated, map and oneof fields.
- Add client-streaming request message list editor.
- Validate required Proto2 fields and oneof exclusivity before sending.
- Keep Form and JSON modes synchronized through a single request body.
- Add `examples/grpc-form-demo.proto`.

### Changed
- Opening a gRPC request or selecting an RPC method focuses the generated Body form.


## [1.0.7] - 2026-12-28

### Added
- Pointer-driven tab reordering with a dedicated drag handle.
- Drop-before/drop-after positioning and drag state feedback.
- Keyboard tab reordering with Alt + Left/Right.
- GitHub issue templates, pull request template, contribution guide, security policy and code of conduct.
- Windows CI and tag-based installer release workflows.

### Changed
- Synchronized package, Cargo and Tauri versions to 1.0.7.
- Added MIT license metadata and public repository documentation.

### Fixed
- Improved tab reordering reliability in the Tauri WebView by avoiding dependence on HTML5 custom MIME drag-and-drop behavior.
