export type Protocol = "REST" | "gRPC" | "GraphQL" | "SOAP" | "WebSocket" | "MQTT" | "SSE" | "TCP" | "UDP";
export type Header = { key: string; value: string; enabled: boolean };
export type ApiRequest = {
  id: string;
  name: string;
  protocol: Protocol;
  method: string;
  url: string;
  headers: Header[];
  body: string;
  preScript?: string;
  postScript?: string;
  folderId?: string | null;
  protocolConfig?: Record<string, unknown>;
  createdAt: number;
};
export type HttpResult = {
  status: number; statusText: string; elapsedMs: number; sizeBytes: number;
  headers: [string, string][]; body: string; finalUrl: string;
  timing: {
    dnsLookupMs: number;
    requestToHeadersMs: number;
    downloadMs: number;
    totalMs: number;
    dnsPerformed: boolean;
    resolvedAddresses: string[];
    connectionPhaseNote: string;
  };
};
export type ConnectionTestResult = {
  status: "connected" | "failed" | "unverified" | string;
  reachable: boolean | null;
  protocolSupported: boolean | null;
  message: string;
  host: string;
  port: number;
  dnsMs: number;
  connectMs: number;
  handshakeMs: number;
  totalMs: number;
  resolvedAddresses: string[];
  httpStatus?: number | null;
};
export type ProtoField = {
  name: string;
  jsonName: string;
  kind: string;
  typeName?: string | null;
  repeated: boolean;
  map: boolean;
  required: boolean;
  supportsPresence: boolean;
  oneof?: string | null;
  enumValues: string[];
  fields: ProtoField[];
  mapKeyType?: string | null;
  mapValueType?: string | null;
};
export type ProtoMethod = {
  name: string; fullName: string; inputType: string; outputType: string;
  clientStreaming: boolean; serverStreaming: boolean;
  inputFields: ProtoField[];
};
export type ProtoService = { name: string; methods: ProtoMethod[] };
export type ProtoInfo = {
  services: ProtoService[];
  messageCount: number;
  enumCount: number;
  /** Portable compiled FileDescriptorSet; includes imported Proto dependencies. */
  descriptorSetBase64?: string;
};
