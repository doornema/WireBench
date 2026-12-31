# gRPC Schema-Driven Request Forms

Wirebench derives request controls from compiled descriptors of an imported `.proto` file or descriptors returned by gRPC Server Reflection. It does not guess field names or infer types from example payloads.

## Quick start

1. Select **gRPC**.
2. Enter the server endpoint.
3. Choose **Load Proto** and import the `.proto` file, or use **Server Reflection** when the server exposes the reflection service.
4. Choose a service and RPC method.
5. Wirebench selects the **Body → Form** view and builds the request editor from that method's input message.
6. Fill the fields and press **Invoke**.

The generated form and JSON editor edit the same request body. Switching between Form and JSON preserves the current values.

## Supported field controls

| Proto field | Form control |
|---|---|
| `string` | Text input |
| `bytes` | Base64 text input |
| `bool` | Unset / true / false selector |
| `int32`, `uint32`, `sint32`, `fixed32`, `sfixed32` | Numeric text input |
| `int64`, `uint64`, `sint64`, `fixed64`, `sfixed64` | 64-bit-safe text input; JSON value is kept as a string |
| `float`, `double` | Decimal input |
| `enum` | Select populated from declared enum values |
| nested `message` | Nested field group |
| `repeated` | Add/remove item list |
| `map` | JSON object editor |
| `oneof` | Selecting a member removes the other members of the same oneof group |

Nested message schemas are expanded to a bounded depth. Recursive message references beyond that limit are shown as JSON editors to prevent an infinite form.

## Streaming requests

For client-streaming and bidirectional RPCs, the Form view displays a list of request messages:
- Add a message to the stream.
- Fill each message independently.
- Remove messages before invoking.

The request body is serialized as a JSON array, matching the native gRPC engine's client-streaming input format.

Server-streaming and unary methods use one request message object.

## Required fields and validation

- Fields marked `required` in Proto2 descriptors are labeled and validated before the request is sent.
- `oneof` groups are validated so only one member is present.
- Nested required fields are checked when their containing message is included.
- Repeated message items are validated individually.
- Invalid JSON in map or recursive-message editors is not committed to the request body until it parses.

**Proto3 limitation:** Proto3 has no schema-level `required` label. A normal proto3 scalar can be omitted and will use its protobuf default. Wirebench displays all fields but does not invent application-specific required rules. If a service requires a field at the business level, that rule must be supplied by validation annotations or service documentation.

## JSON mode

Use **Body → JSON** when:
- You want to paste an existing request payload.
- You need to represent a recursive message shape.
- You want to edit a map or an unsupported well-known type manually.
- You are using a reflection server that does not return input field descriptors.

The native request engine still validates and decodes the JSON against the compiled message descriptor before sending.

## Compatibility with older saved requests

Saved requests from earlier Wirebench releases may contain Proto source and cached service metadata without field schemas. When an older imported Proto request is opened, Wirebench automatically re-runs local Proto inspection and refreshes the schema. No source file is uploaded.


## Portable Proto storage

After a `.proto` file is compiled, Wirebench stores a Base64-encoded protobuf `FileDescriptorSet` alongside the source and reflected service/method metadata. The descriptor set contains the imported definitions used during compilation, not only the root file.

Consequences:

- The original `.proto` file can be moved or deleted after import.
- The additional import directory is not needed for later invocations of that saved request.
- Service and method lists are restored when the workspace is reopened.
- Each request keeps independent per-method request bodies.
- Wirebench Native backup stores each compiled descriptor once in a `protoBundles` manifest (rather than duplicating it in every request) and restores the bundle into saved requests and open tabs.

Older workspaces created before descriptor bundles existed are migrated by recompiling the stored Proto source when the source and import directory are still available. If an old workspace references an already-deleted external import file and has no saved descriptor bundle, that missing dependency cannot be reconstructed automatically.
