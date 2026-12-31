# Changelog

## [1.1.4] - 2026-12-31

### Improved
- Replaced the short CSS-based tab FLIP transition with retargetable Web Animations API transitions (340ms, eased deceleration) so tabs continue smoothly from their current visual position during rapid dragging.
- Coalesced high-frequency pointer events to at most one tab reorder per animation frame and flushes the final pending target on pointer-up.
- Cancels in-flight tab animations cleanly when reduced motion is enabled or the component unmounts.
- Resets the drag target when the pointer leaves the tab strip, avoiding stale hover targets.


## [1.1.3] - 2026-12-31

### Fixed
- Restore the active gRPC Proto source, service, method, field schema and TLS mode immediately when the app starts from a saved workspace.
- Preserve per-method gRPC request bodies when switching between methods and when saving/restoring tabs.
- Keep the Settings panel within its own scroll container at high interface scales, with stable scrollbar space and responsive controls.
- Rebuilt REST Auth UI with consistent credential cards, labelled inputs, token reveal control and RTL/light-theme styling.
- Added Chrome-like FLIP animation to tab reordering, with reduced-motion support.

### Added
- Compile imported Proto files into a portable FileDescriptorSet, including imported dependencies.
- Store the descriptor bundle with each gRPC request and use it for invocation so the original `.proto` and its import directory are no longer needed after import.
- Include a deduplicated `protoBundles` manifest in Wirebench Native backups and rehydrate it on import.
- Added a Rust regression test for descriptor bundle round-tripping with imported Proto files.


## [1.1.2] - 2026-12-31

### Fixed
- Fixed Rust E0505 in `connection.rs`: DNS lookup now receives an owned hostname, so error paths can safely move the original host into the result.
- Removed unused `std::str::FromStr` and `futures_util::SinkExt` imports from the connection module.
- Renamed the unused HEAD-probe error binding to `_error` to remove the compiler warning.


## [1.1.1] - 2026-12-28

### Fixed
- Fixed the implicit `any` TypeScript error in the DNS address list by explicitly typing resolved address values as strings.
- Corrected REST raw-body handling with explicit body modes and automatic JSON/text `Content-Type` when the user has not supplied one.
- Explicit request bodies are sent for any HTTP method, including GET and HEAD, when configured.
- Reqwest now owns HTTP framing headers so stale imported `Content-Length` or `Transfer-Encoding` values cannot truncate or suppress a body.

### Added
- REST Body modes: None, Raw, x-www-form-urlencoded and multipart/form-data.
- Multipart text/file fields, repeated field names, enabled/disabled rows, editable filename, per-file MIME override and automatic MIME detection.
- Streaming multipart file uploads from disk to avoid buffering complete files in memory.
- Native file picker for multipart file fields.
- Postman `formdata` and `urlencoded` import/export compatibility.
- OpenAPI multipart and URL-encoded schema import/export.
- HTTP body mode documentation and a Postman multipart/urlencoded example collection.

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
