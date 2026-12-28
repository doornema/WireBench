import type { ApiRequest, Header, Protocol } from "./types";

const id = () => crypto.randomUUID();
const headers = (items: any[] = []): Header[] => items.map((h) => ({
  key: String(h.key ?? h.name ?? ""),
  value: String(h.value ?? ""),
  enabled: h.disabled !== true
})).filter(h => h.key);

function flattenPostman(items: any[], out: ApiRequest[]) {
  for (const item of items ?? []) {
    if (Array.isArray(item.item)) flattenPostman(item.item, out);
    if (!item.request) continue;
    const r = item.request;
    const rawUrl = typeof r.url === "string" ? r.url : (r.url?.raw ?? "");
    const body = r.body?.raw ?? "";
    out.push({
      id: id(), name: item.name ?? "Imported request", protocol: "REST",
      method: String(r.method ?? "GET").toUpperCase(), url: rawUrl,
      headers: headers(r.header ?? []), body: String(body), createdAt: Date.now()
    });
  }
}

function flattenHoppscotch(data: any, out: ApiRequest[]) {
  const requests = [
    ...(Array.isArray(data.requests) ? data.requests : []),
    ...(Array.isArray(data.data?.requests) ? data.data.requests : [])
  ];
  for (const r of requests) {
    const rawHeaders = Array.isArray(r.headers) ? r.headers : (r.request?.headers ?? []);
    const endpoint = r.endpoint ?? r.url ?? r.request?.url ?? "";
    const body = typeof r.body === "string" ? r.body : (r.body?.body ?? r.body?.content ?? "");
    out.push({
      id: id(), name: r.name ?? r.title ?? "Hoppscotch request",
      protocol: "REST", method: String(r.method ?? "GET").toUpperCase(),
      url: String(endpoint), headers: headers(rawHeaders), body: String(body ?? ""),
      createdAt: Date.now()
    });
  }
  for (const folder of data.folders ?? data.data?.folders ?? []) {
    flattenHoppscotch(folder, out);
  }
}

function sampleFromSchema(schema: any): any {
  if (!schema) return {};
  if (schema.example !== undefined) return schema.example;
  if (schema.default !== undefined) return schema.default;
  if (schema.type === "object") {
    const result: Record<string, any> = {};
    for (const [key, value] of Object.entries(schema.properties ?? {})) result[key] = sampleFromSchema(value);
    return result;
  }
  if (schema.type === "array") return [sampleFromSchema(schema.items)];
  if (schema.type === "string") return schema.enum?.[0] ?? "string";
  if (schema.type === "integer" || schema.type === "number") return 0;
  if (schema.type === "boolean") return false;
  return {};
}

function importOpenApi(data: any): ApiRequest[] {
  const server = data.servers?.[0]?.url ?? (() => {
    const scheme = data.schemes?.[0] ?? "https";
    return data.host ? `${scheme}://${data.host}${data.basePath ?? ""}` : "";
  })();
  const methods = new Set(["get", "post", "put", "patch", "delete", "head", "options"]);
  const out: ApiRequest[] = [];
  for (const [path, pathItem] of Object.entries<any>(data.paths ?? {})) {
    for (const [method, operation] of Object.entries<any>(pathItem ?? {})) {
      if (!methods.has(method.toLowerCase()) || !operation || typeof operation !== "object") continue;
      const params = [...(pathItem.parameters ?? []), ...(operation.parameters ?? [])];
      const query = params.filter((p: any) => p.in === "query").map((p: any) => `${encodeURIComponent(p.name)}=${encodeURIComponent(String(p.example ?? p.default ?? `{{${p.name}}}`))}`);
      const pathWithVariables = String(path).replace(/\{([^}]+)\}/g, "{{$1}}");
      let url = `${String(server).replace(/\/$/, "")}${pathWithVariables}`;
      if (query.length) url += `${url.includes("?") ? "&" : "?"}${query.join("&")}`;
      const requestHeaders: Header[] = params.filter((p: any) => p.in === "header").map((p: any) => ({
        key: String(p.name), value: String(p.example ?? p.default ?? `{{${p.name}}}`), enabled: true
      }));
      let body = "";
      const jsonContent = operation.requestBody?.content?.["application/json"];
      if (jsonContent) {
        const example = jsonContent.example ?? Object.values<any>(jsonContent.examples ?? {})[0]?.value;
        body = JSON.stringify(example ?? sampleFromSchema(jsonContent.schema), null, 2);
        requestHeaders.push({ key: "Content-Type", value: "application/json", enabled: true });
      } else if (operation.parameters?.some((p: any) => p.in === "body")) {
        const bodyParam = operation.parameters.find((p: any) => p.in === "body");
        body = JSON.stringify(sampleFromSchema(bodyParam.schema), null, 2);
        requestHeaders.push({ key: "Content-Type", value: "application/json", enabled: true });
      }
      out.push({
        id: id(), name: operation.summary ?? operation.operationId ?? `${method.toUpperCase()} ${path}`,
        protocol: "REST", method: method.toUpperCase(), url, headers: requestHeaders,
        body, createdAt: Date.now()
      });
    }
  }
  return out;
}

export function importCollection(text: string, fileName: string): ApiRequest[] {
  const data = JSON.parse(text);
  const out: ApiRequest[] = [];
  if ((data.format === "wirebench-collection" || data.format === "protopilot-collection") && Array.isArray(data.requests)) {
    return data.requests.map((request: any) => ({
      ...request,
      id: id(),
      protocol: request.protocol ?? "REST",
      headers: Array.isArray(request.headers) ? request.headers : [],
      createdAt: Date.now()
    } as ApiRequest));
  } else if (data.info?.schema?.includes("postman") || Array.isArray(data.item)) {
    flattenPostman(data.item ?? [], out);
  } else if (Array.isArray(data.requests) || Array.isArray(data.folders) || data.data?.requests) {
    flattenHoppscotch(data, out);
  } else if (data.openapi || data.swagger) {
    out.push(...importOpenApi(data));
  } else {
    throw new Error(`Unsupported collection format: ${fileName}`);
  }
  return out;
}

export function exportPostman(requests: ApiRequest[]) {
  return {
    info: {
      name: "Wirebench Export",
      schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
    },
    item: requests.map(r => ({
      name: r.name,
      request: {
        method: r.method,
        header: r.headers.filter(h => h.enabled).map(h => ({ key: h.key, value: h.value })),
        url: { raw: r.url },
        body: r.body ? { mode: "raw", raw: r.body } : undefined
      }
    }))
  };
}


export function exportHoppscotch(requests: ApiRequest[], collectionName = "Wirebench Export") {
  return {
    v: 2,
    name: collectionName,
    folders: [],
    requests: requests.filter(r => ["REST", "GraphQL", "SOAP"].includes(r.protocol)).map(r => ({
      v: "1",
      name: r.name,
      method: r.method,
      endpoint: r.url,
      headers: r.headers.filter(h => h.enabled).map(h => ({ key: h.key, value: h.value, active: true })),
      params: [],
      body: { contentType: r.protocol === "SOAP" ? "application/xml" : "application/json", body: r.body }
    }))
  };
}

export function exportOpenApi(requests: ApiRequest[], title = "Wirebench Export") {
  const paths: Record<string, any> = {};
  const servers = new Map<string, true>();
  for (const request of requests) {
    if (request.protocol !== "REST") continue;
    try {
      const url = new URL(request.url);
      servers.set(url.origin, true);
      const path = url.pathname || "/";
      const method = request.method.toLowerCase();
      const queryParameters = Array.from(url.searchParams.entries()).map(([name, value]) => ({
        name, in: "query", required: false, schema: { type: "string", default: value }
      }));
      const headerParameters = request.headers.filter(header => header.enabled && header.key.trim()
        && !["authorization", "content-type", "accept"].includes(header.key.toLowerCase())).map(header => ({
          name: header.key, in: "header", required: false, schema: { type: "string", default: header.value }
        }));
      const parameters = [...queryParameters, ...headerParameters];
      const operation: any = {
        operationId: request.name.replace(/[^A-Za-z0-9_]+/g, "_").replace(/^([^A-Za-z_])/, "op_$1"),
        summary: request.name,
        parameters,
        responses: { "200": { description: "Successful response" } }
      };
      const contentType = request.headers.find(h => h.enabled && h.key.toLowerCase() === "content-type")?.value || "application/json";
      if (request.body && !["GET", "HEAD"].includes(request.method.toUpperCase())) {
        let example: any = request.body;
        try { example = JSON.parse(request.body); } catch {}
        operation.requestBody = {
          required: true,
          content: { [contentType]: { example } }
        };
      }
      paths[path] ??= {};
      paths[path][method] = operation;
    } catch { /* Invalid/non-HTTP URL is skipped for OpenAPI export. */ }
  }
  return {
    openapi: "3.1.0",
    info: { title, version: "1.0.0" },
    servers: Array.from(servers.keys()).map(url => ({ url })),
    paths
  };
}
