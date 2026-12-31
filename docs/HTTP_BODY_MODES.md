# HTTP Request Body Modes

Wirebench supports four HTTP body modes for REST requests.

## Raw

- Sends the Body editor contents as bytes.
- Preserves an explicitly supplied `Content-Type`.
- Lets Reqwest calculate `Content-Length` / transfer framing; stale manually imported framing headers are ignored.
- If no `Content-Type` is enabled, Wirebench detects valid JSON and uses `application/json`; otherwise it uses `text/plain; charset=utf-8`.
- TLS, mTLS, environment variables and secret references are resolved before sending.

## None

- Sends no request body.
- Existing body text remains in the request so switching back to Raw does not discard it.

## x-www-form-urlencoded

- Add multiple key/value rows.
- Duplicate field names are supported.
- Disabled rows are omitted.
- Names and values support environment and secret references.
- The Rust engine performs URL encoding and sends `application/x-www-form-urlencoded; charset=utf-8`.

## multipart/form-data

- Add text fields and file fields.
- Duplicate field names are supported (including multiple files under the same field name).
- Each row can be enabled or disabled.
- Select a local file using the native file picker.
- Set a per-file MIME type and filename, or leave MIME blank for automatic detection from the file extension.
- File bytes are streamed from disk; the complete file is not buffered in application memory.
- Reqwest generates the multipart boundary and matching `Content-Type`. Do not manually set a multipart `Content-Type` header; Wirebench removes it for this body mode.
- File paths are stored in the local request configuration so the request can be reused. Native collection exports may therefore contain local file paths; review them before sharing.

## Sending

- Wirebench sends an explicitly configured body for any HTTP method, including GET and HEAD, so private APIs and gateways with non-standard method semantics can be tested.
- Some proxies and servers reject or ignore GET/HEAD bodies according to HTTP semantics; use this capability only when the target service expects it.
- Request headers, authentication, TLS/mTLS, timeout and request timing are shared across all body modes.

## Postman interoperability

- Postman `formdata` imports as multipart fields.
- Postman `urlencoded` imports as URL-encoded fields.
- Postman exports preserve text/file rows, disabled state, MIME type and selected file path where available.
- OpenAPI imports `multipart/form-data` and `application/x-www-form-urlencoded` schemas into editable fields.
- OpenAPI exports multipart and URL-encoded schemas, including binary file properties.
- Wirebench Native export preserves all body-mode metadata and selected local file paths.
