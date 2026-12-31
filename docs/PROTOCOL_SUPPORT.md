# Protocol Support Matrix

This matrix describes the current implementation scope. Protocol standards include optional features that may not all be exposed by the UI.

| Protocol | Current coverage | Known limitations |
|---|---|---|
| HTTP / REST | Common HTTP methods, raw, URL-encoded and multipart bodies, streamed file uploads, repeated fields, per-file MIME/filename, timeout, response details, TLS and mTLS | Advanced cookie jar and full browser-like cache controls are not included |
| GraphQL HTTP | Query and mutation over HTTP | Advanced schema explorer and introspection UI are not included |
| GraphQL subscriptions | `graphql-transport-ws` handshake, subscribe, next, complete and ping/pong | Not every vendor-specific subscription protocol is supported |
| SOAP | SOAP 1.1/1.2 raw XML over HTTP | Complex WSDL/XSD payloads may need manual editing |
| WSDL | WSDL 1.1 operation and endpoint template import | Full XSD type-driven body generation is not included |
| gRPC | Imported `.proto` with embedded portable FileDescriptorSet (including imports), schema-driven forms, per-method bodies, Native backup/restore, nested/repeated/map/enum/oneof fields, required-field validation, unary and streaming | Server Reflection mode has its own server/library limitations; verify streaming coverage against the target service |
| gRPC Reflection | Service discovery and dynamic invocation | Server must expose reflection; custom mTLS identity is not exposed in reflection mode |
| MQTT 3.1.1 | Connect, publish, subscribe, QoS 0/1/2, retain, TCP/TLS/WS/WSS | Broker-specific extensions are not guaranteed |
| MQTT 5 | Main publish/subscribe flow and selected publish properties | Full CONNECT/WILL/user-property/shared-subscription property editor is not included |
| WebSocket | WS/WSS, custom headers, subprotocol, text/binary messages | Extension negotiation and advanced frame inspection are limited |
| SSE | Event parsing, Last-Event-ID and automatic reconnect | Advanced proxy-specific reconnect policies are not included |
| TCP | Raw TCP send/receive, TLS and mTLS | Custom cipher-suite policy is not exposed |
| UDP | Raw datagram send/receive | DTLS is not included |
| Load testing | Bounded concurrent HTTP request generation and latency metrics | Not a distributed load generator; does not currently load-test gRPC or MQTT |

## Security defaults

- Certificate verification is enabled by default.
- Insecure TLS must only be used for controlled development/testing.
- Private keys and long-lived secrets should be stored in the OS credential store.
- Load testing must only be used against authorized targets.


## Connection diagnostics and timing

The connection test performs a protocol-appropriate safe probe: HTTP response headers for REST/GraphQL/SOAP/SSE, an HTTP/2 channel-ready check for gRPC, WebSocket upgrade, MQTT CONNECT/CONNACK, TCP connect/TLS handshake, or a local UDP socket setup. UDP cannot prove remote reachability without an application-level reply and is therefore reported as unverified.

HTTP timing reports DNS preflight, time from request start to response headers, body download and total duration. The request-to-headers phase includes TCP/TLS setup, request upload, redirects and server time-to-first-byte; Reqwest does not expose those internal phases independently. gRPC timing reports DNS preflight, channel connection (including TCP/TLS) and RPC round trip. DNS preflight is diagnostic; gRPC and some other protocol transports may resolve the hostname again during their own connection setup.
