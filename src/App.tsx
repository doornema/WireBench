import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open as openFileDialog, save as saveFileDialog } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import {
  Activity, ArrowDownToLine, Braces, ChevronDown, CircleHelp, Clock3, Code2,
  Command, FileCode2, Folder, FolderOpen, Globe2, History, Import, Layers3,
  MoreHorizontal, Plus, Radio, Rocket, Save, Search, Settings2, ShieldCheck,
  SquareTerminal, Trash2, Upload, Zap, Play, X, Check, Copy, FolderPlus, Pencil, GripVertical,
  Wifi, Eye, EyeOff
} from "lucide-react";
import type { ApiRequest, Header, HttpResult, ProtoField, ProtoInfo, ProtoService, Protocol, ConnectionTestResult } from "./types";
import { exportPostman, exportHoppscotch, exportOpenApi, importCollection } from "./importers";

type Language = "en" | "fa";
type Theme = "dark" | "light" | "midnight" | "nord" | "system";
type Density = "comfortable" | "compact";
type Accent = "lime" | "blue" | "violet" | "orange";
type ProtocolEvent = { sessionId: string; protocol: string; kind: string; data: any; timestamp: number };
type HistoryItem = { id: string; name: string; protocol: Protocol; method: string; url: string; status?: number; elapsedMs?: number; at: number; request: ApiRequest };
type EnvironmentProfile = { id: string; name: string; json: string };
type HttpFormField = {
  id: string;
  name: string;
  enabled: boolean;
  kind: "text" | "file";
  value: string;
  filePath?: string;
  fileName?: string;
  contentType?: string;
};
type WorkspaceFolder = { id: string; name: string };
type WorkspaceMeta = { id: string; name: string };
type WorkspaceSnapshot = { requests: ApiRequest[]; folders: WorkspaceFolder[]; tabs: ApiRequest[]; activeTabId: string };
const translations: Record<Language, Record<string,string>> = {
  en: {},
  fa: {
    "Collections":"مجموعه‌ها","History":"تاریخچه","Proto files":"فایل‌های Proto","Settings":"تنظیمات","Environments":"محیط‌ها",
    "Search requests":"جست‌وجوی درخواست‌ها","API Playground":"محیط آزمایش API","No saved requests yet":"هنوز درخواستی ذخیره نشده است",
    "New request":"درخواست جدید","Local workspace":"فضای کاری محلی","Saved locally":"ذخیره‌شده روی دستگاه",
    "Recent requests will appear here.":"درخواست‌های اخیر در این قسمت نمایش داده می‌شوند.","Import .proto":"وارد کردن فایل Proto",
    "Request timeout":"مهلت انتظار درخواست","milliseconds":"میلی‌ثانیه",
    "Disable TLS verification (HTTP)":"غیرفعال‌کردن بررسی گواهی TLS (HTTP)",
    "Changes are applied to new requests. Keep certificate verification enabled unless you are testing a trusted development endpoint.":"تغییرات برای درخواست‌های بعدی اعمال می‌شوند. بررسی گواهی را فقط هنگام آزمایش سرویس توسعه مورداعتماد غیرفعال کنید.",
    "Environment":"محیط","No environment":"بدون محیط","Save":"ذخیره","Select service":"انتخاب سرویس","Select method":"انتخاب متد",
    "Load Proto":"بارگذاری Proto","Request:":"درخواست:","Response:":"پاسخ:","Client streaming":"جریان ورودی کلاینت",
    "Unary input":"ورودی تکی","Server streaming":"جریان خروجی سرور","Single response":"پاسخ تکی",
    "Params":"پارامترها","Headers":"هدرها","Auth":"احراز هویت","Body":"بدنه","Scripts":"اسکریپت‌ها",
    "Add header":"افزودن هدر","Format":"قالب‌بندی","Authorization type":"نوع احراز هویت",
    "Inherit / None":"بدون احراز هویت","Bearer Token":"توکن Bearer","Basic Auth":"احراز هویت Basic",
    "API Key":"کلید API","OAuth 2.0":"OAuth 2.0",
    "Authorization profiles and OAuth token flows are part of the next security module. For this build, add authorization values as headers.":"مدیریت پروفایل‌های احراز هویت و جریان OAuth در ماژول امنیتی تکمیل می‌شود. در این نسخه مقادیر احراز هویت را به‌صورت هدر اضافه کنید.",
    "Response":"پاسخ","Pretty":"قالب‌بندی‌شده","Raw":"خام","Cookies":"کوکی‌ها","Request failed":"اجرای درخواست ناموفق بود",
    "Ready when you are":"آماده اجرای درخواست","Send a request to inspect its response, headers and timing.":"درخواستی ارسال کنید تا پاسخ، هدرها و زمان اجرا نمایش داده شوند.",
    "Ready":"آماده","Wirebench Engine · Local":"موتور Wirebench · محلی",
    "No response cookies exposed in this build.":"در این نسخه کوکی‌های پاسخ جداگانه نمایش داده نمی‌شوند.",
    "Import collection":"وارد کردن مجموعه","Bring your existing API requests into Wirebench.":"درخواست‌های فعلی خود را به Wirebench وارد کنید.",
    "Postman Collection":"مجموعه Postman","Import Postman v2.1 JSON exports":"ورود فایل JSON نسخه ۲.۱ Postman",
    "Hoppscotch Collection":"مجموعه Hoppscotch","Import Hoppscotch JSON exports":"ورود فایل JSON خروجی Hoppscotch",
    "Imported requests are stored locally in this workspace.":"درخواست‌های واردشده به‌صورت محلی در این فضای کاری ذخیره می‌شوند.",
    "Load Protocol Buffers":"بارگذاری Protocol Buffers","Import a .proto file and discover services and methods.":"فایل ‎.proto را وارد کنید تا سرویس‌ها و متدها شناسایی شوند.",
    "Choose .proto file":"انتخاب فایل ‎.proto","Select a file from your computer":"یک فایل از رایانه انتخاب کنید",
    "Additional import directory (optional)":"مسیر پوشه فایل‌های وابسته (اختیاری)",
    "Proto files are compiled locally. Imported definitions are not uploaded.":"فایل‌های Proto به‌صورت محلی کامپایل می‌شوند و جایی بارگذاری نمی‌شوند.",
    "Language":"زبان برنامه","Theme":"پوسته برنامه","Dark mode":"حالت تیره","Light mode":"حالت روشن",
    "Interface scale":"بزرگ‌نمایی رابط کاربری","Reset appearance":"بازنشانی ظاهر",
    "English":"English","فارسی":"فارسی","Header name":"نام هدر","Value":"مقدار","JSON / Raw":"JSON / متن خام",
    "Query parameters are parsed from the URL. Editing grid is coming next.":"پارامترهای Query از نشانی URL خوانده می‌شوند. ویرایش جدولی در نسخه بعدی اضافه می‌شود.",
    "Pre-request and post-response scripts are reserved for the scripting module.":"اجرای اسکریپت قبل و بعد از درخواست در ماژول اسکریپت‌ها اضافه خواهد شد.",
    "Request saved":"درخواست ذخیره شد","requests imported":"درخواست وارد شد","Loaded services":"سرویس شناسایی شد",
    "Sending...":"در حال ارسال...","Calling...":"در حال فراخوانی...","Send":"ارسال","Invoke":"فراخوانی",
    "Choose a service and method":"ابتدا سرویس و متد را انتخاب کنید","Import":"وارد کردن","Export Postman":"خروجی Postman",
    "Connection settings":"تنظیمات اتصال","Language and appearance":"زبان و ظاهر",
    "MQTT":"MQTT","SSE":"رویدادهای زنده (SSE)","TCP":"سوکت TCP","UDP":"سوکت UDP",
    "Connect":"اتصال","Disconnect":"قطع اتصال","Publish":"انتشار پیام","Subscribe":"اشتراک",
    "Topic":"تاپیک","Payload":"محتوای پیام","QoS":"سطح QoS","Retain":"نگهداری پیام",
    "Connect to broker":"اتصال به بروکر","Connect to stream":"اتصال به جریان","Connect socket":"اتصال سوکت",
    "Send message":"ارسال پیام","Text":"متن","Hex":"هگز","Clear log":"پاک کردن گزارش",
    "Client ID":"شناسه کلاینت","Username":"نام کاربری","Password":"رمز عبور","Keep alive":"Keep Alive (ثانیه)",
    "TLS":"TLS","No events yet":"هنوز رویدادی دریافت نشده است","Connection log":"گزارش اتصال",
    "Raw socket tools":"ابزار سوکت خام","Live event stream":"جریان رویداد زنده","Broker messaging":"پیام‌رسانی بروکر",
    "OpenAPI / Swagger":"OpenAPI / Swagger","Import OpenAPI JSON":"ورود فایل OpenAPI / Swagger","OpenAPI endpoints are converted into REST requests.":"اندپوینت‌های OpenAPI به درخواست‌های REST تبدیل می‌شوند.",
    "Environment variables":"متغیرهای محیطی","Environment JSON":"متغیرهای محیطی (JSON)","Add parameter":"افزودن پارامتر","Clear history":"پاک کردن تاریخچه",
    "Use {{variableName}} in URLs, headers, request bodies and protocol endpoints. Variables are stored locally.":"از {{variableName}} در URL، هدرها، بدنه درخواست و آدرس پروتکل‌ها استفاده کنید. متغیرها محلی ذخیره می‌شوند.",

    "Load test":"تست بار","Run load test":"اجرای تست بار","Running...":"در حال اجرا...",
    "Target URL":"نشانی مقصد","Concurrency":"تعداد هم‌زمانی","Duration (ms)":"مدت اجرا (میلی‌ثانیه)",
    "Load testing sends real traffic to the selected endpoint. Use only systems you own or are authorized to test.":"تست بار ترافیک واقعی به مقصد ارسال می‌کند. فقط سامانه‌هایی را آزمایش کنید که مالک آن هستید یا مجوز تست آن را دارید.",
    "MQTT version":"نسخه MQTT","Transport":"روش انتقال","TLS / mTLS":"TLS / mTLS",
    "Auto reconnect":"اتصال مجدد خودکار","Start GraphQL Subscription":"شروع اشتراک GraphQL",
    "Discovered through server reflection":"از طریق Server Reflection شناسایی شده",
    "Import WSDL / SOAP operations":"وارد کردن عملیات WSDL / SOAP",
    "Secret Vault (OS Credential Store)":"خزانه رمزها (ذخیره‌ساز سیستم‌عامل)",
    "Secret key":"نام رمز","Secret value":"مقدار رمز","Save secret":"ذخیره رمز",
    "Load":"بارگذاری","Delete":"حذف","TLS / mTLS Certificates":"گواهی‌های TLS / mTLS",
    "Root CA PEM":"گواهی Root CA (PEM)","Client certificate PEM":"گواهی کلاینت (PEM)",
    "Client private key PEM":"کلید خصوصی کلاینت (PEM)","Grant type":"نوع مجوز",
    "Authorization URL":"نشانی مجوز","Token URL":"نشانی توکن",
    "Client Secret":"رمز کلاینت","Redirect URI":"نشانی بازگشت","Scopes":"دسترسی‌ها",
    "Authorization Code + PKCE":"Authorization Code + PKCE","Client Credentials":"اعتبارنامه کلاینت",
    "1. Authorize in browser":"۱. تأیید هویت در مرورگر","2. Exchange code for token":"۲. دریافت توکن با کد",
    "Authorization code":"کد مجوز","Returned state":"State برگشتی","Access token":"توکن دسترسی",
    "Refresh token":"توکن تمدید","Request access token":"دریافت توکن دسترسی",
    "Pre-request (Rhai)":"اسکریپت قبل از درخواست (Rhai)",
    "Post-response / Assertions (Rhai)":"اسکریپت بعد از پاسخ / آزمون‌ها (Rhai)",
    "Required":"الزامی","Add":"افزودن","Remove message":"حذف پیام",
    "No items. Add an item to include this field.":"موردی اضافه نشده است؛ برای افزودن این فیلد یک مورد بسازید.",
    "Add stream message":"افزودن پیام به جریان","Unset":"بدون مقدار",
    "Select enum":"انتخاب مقدار","Base64 encoded bytes":"بایت‌های کدگذاری‌شده Base64",
    "Open JSON editor":"باز کردن ویرایشگر JSON",
     "Body type":"نوع بدنه","None":"بدون بدنه","Form URL Encoded":"فرم URL Encoded",
    "Multipart Form":"فرم چندبخشی","Add field":"افزودن فیلد","Field name":"نام فیلد",
      "Field value":"مقدار فیلد","File":"فایل","Choose file":"انتخاب فایل","File name":"نام فایل",
    "No file selected":"فایلی انتخاب نشده","Remove field":"حذف فیلد",
    "Form fields are sent as application/x-www-form-urlencoded.":"فیلدها با فرمت application/x-www-form-urlencoded ارسال می‌شوند.",
    "Multipart fields support text values, files, repeated field names and per-file content types.":"فرم چندبخشی از متن، فایل، نام‌های تکراری و Content-Type مستقل برای هر فایل پشتیبانی می‌کند.",
    "Raw request body":"بدنه خام درخواست","The body is disabled for this request.":"بدنه برای این درخواست غیرفعال است.",
    "Input field schema is unavailable":"ساختار فیلدهای ورودی در دسترس نیست"
  }
};
const tFor = (language: Language, key: string) => translations[language][key] ?? key;

const uid = () => crypto.randomUUID();
const initial: ApiRequest = {
  id: uid(), name: "New request", protocol: "REST", method: "GET",
  url: "https://jsonplaceholder.typicode.com/todos/1",
  headers: [{ key: "Accept", value: "application/json", enabled: true }],
  body: "", createdAt: Date.now()
};
// Legacy storage namespace is intentionally retained so existing ProtoPilot installs keep all local workspaces and preferences.
const storeKey = "protopilot.workspace.v1";
const workspaceListKey = "protopilot.workspaces.v1";
const activeWorkspaceKey = "protopilot.active-workspace.v1";
const workspaceStorageKey = (id: string) => `protopilot.workspace.${id}.v2`;
const readWorkspaceSnapshot = (id: string): WorkspaceSnapshot | null => {
  try {
    const value = localStorage.getItem(workspaceStorageKey(id));
    if (value) return JSON.parse(value) as WorkspaceSnapshot;
    if (id === "personal") {
      const legacy = JSON.parse(localStorage.getItem(storeKey) || "[]") as ApiRequest[];
      if (legacy.length) return { requests: legacy, folders: [], tabs: [legacy[0]], activeTabId: legacy[0].id };
    }
  } catch {}
  return null;
};

function App() {
  const [workspaceList, setWorkspaceList] = useState<WorkspaceMeta[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(workspaceListKey) || "null");
      if (Array.isArray(saved) && saved.length) return saved;
    } catch {}
    return [{ id: "personal", name: "Personal workspace" }];
  });
  const [workspaceId, setWorkspaceId] = useState(() => {
    const requested = localStorage.getItem(activeWorkspaceKey) || "personal";
    try {
      const saved = JSON.parse(localStorage.getItem(workspaceListKey) || "null");
      return Array.isArray(saved) && saved.length
        ? (saved.some((w: WorkspaceMeta) => w.id === requested) ? requested : saved[0].id)
        : "personal";
    } catch { return "personal"; }
  });
  const [bootWorkspace] = useState<WorkspaceSnapshot | null>(() => readWorkspaceSnapshot(workspaceId));
  const [bootRequests] = useState<ApiRequest[]>(() => bootWorkspace?.requests ?? (() => { try { return JSON.parse(localStorage.getItem(storeKey) || "[]"); } catch { return []; } })());
  const [bootTabs] = useState<ApiRequest[]>(() => bootWorkspace?.tabs?.length ? bootWorkspace.tabs : [bootRequests[0] ?? initial]);
  const [bootActiveId] = useState(() => bootWorkspace?.activeTabId && bootTabs.some(tab => tab.id === bootWorkspace.activeTabId) ? bootWorkspace.activeTabId : bootTabs[0].id);
  const [requests, setRequests] = useState<ApiRequest[]>(bootRequests);
  const [folders, setFolders] = useState<WorkspaceFolder[]>(bootWorkspace?.folders ?? []);
  const [openTabs, setOpenTabs] = useState<ApiRequest[]>(bootTabs);
  const [activeTabId, setActiveTabId] = useState(bootActiveId);
  const [active, setActive] = useState<ApiRequest>(() => bootTabs.find(tab => tab.id === bootActiveId) ?? bootTabs[0] ?? initial);
  const [history, setHistory] = useState<HistoryItem[]>(() => {
    try { return JSON.parse(localStorage.getItem("protopilot.history.v1") || "[]"); } catch { return []; }
  });
  const [protocol, setProtocol] = useState<Protocol>(active.protocol);
  const [tab, setTab] = useState(active.protocol === "gRPC" ? "Body" : "Headers");
  const [responseTab, setResponseTab] = useState("Pretty");
  const [result, setResult] = useState<HttpResult | null>(null);
  const [showTimingTrace, setShowTimingTrace] = useState(false);
  const [connectionTest, setConnectionTest] = useState<ConnectionTestResult | null>(null);
  const [connectionTesting, setConnectionTesting] = useState(false);
  const [grpcResult, setGrpcResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [preferences] = useState(() => {
    try { return JSON.parse(localStorage.getItem("protopilot.preferences.v1") || "{}"); } catch { return {}; }
  });
  const [lang, setLang] = useState<Language>(preferences.lang === "fa" ? "fa" : "en");
  const [theme, setTheme] = useState<Theme>(["dark","light","midnight","nord","system"].includes(preferences.theme) ? preferences.theme : "dark");
  const [systemTheme, setSystemTheme] = useState<"dark" | "light">("dark");
  const [density, setDensity] = useState<Density>(preferences.density === "compact" ? "compact" : "comfortable");
  const [accent, setAccent] = useState<Accent>(["lime","blue","violet","orange"].includes(preferences.accent) ? preferences.accent : "lime");
  const [reduceMotion, setReduceMotion] = useState(preferences.reduceMotion === true);
  const resolvedTheme = theme === "system" ? systemTheme : theme;
  const [zoom, setZoom] = useState<number>(Number.isFinite(preferences.zoom) ? Math.min(125, Math.max(80, preferences.zoom)) : 100);
  const t = (key: string) => tFor(lang, key);
  const [protoSource, setProtoSource] = useState(() => (active.protocolConfig as any)?.grpc?.protoSource ?? "");
  const [protoName, setProtoName] = useState(() => (active.protocolConfig as any)?.grpc?.protoName ?? "");
  const [protoInfo, setProtoInfo] = useState<ProtoInfo | null>(() => {
    const grpc = (active.protocolConfig as any)?.grpc ?? {};
    const savedInfo = grpc.protoInfo ?? null;
    return savedInfo && !savedInfo.descriptorSetBase64 && grpc.descriptorSetBase64
      ? { ...savedInfo, descriptorSetBase64: grpc.descriptorSetBase64 }
      : savedInfo;
  });
  const [selectedService, setSelectedService] = useState(() => (active.protocolConfig as any)?.grpc?.selectedService ?? "");
  const [selectedMethod, setSelectedMethod] = useState(() => (active.protocolConfig as any)?.grpc?.selectedMethod ?? "");
  const [includeDir, setIncludeDir] = useState(() => (active.protocolConfig as any)?.grpc?.includeDir ?? "");
  const [grpcTls, setGrpcTls] = useState(() => (active.protocolConfig as any)?.grpc?.grpcTls ?? preferences.grpcTls === true);
  const [grpcBodyMode, setGrpcBodyMode] = useState<"form" | "json">("form");
  const [grpcFieldDrafts, setGrpcFieldDrafts] = useState<Record<string,string>>({});
  const [reflectionMode, setReflectionMode] = useState(() => (active.protocolConfig as any)?.grpc?.reflectionMode === true);
  const [grpcRootCaPem, setGrpcRootCaPem] = useState("");
  const [clientCertPem, setClientCertPem] = useState("");
  const [clientKeyPem, setClientKeyPem] = useState("");
  const [rootCaPem, setRootCaPem] = useState("");
  const [socketTls, setSocketTls] = useState(preferences.socketTls === true);
  const [socketServerName, setSocketServerName] = useState(preferences.socketServerName ?? "");
  const [mqttVersion, setMqttVersion] = useState<"3.1.1" | "5.0">(preferences.mqttVersion === "5.0" ? "5.0" : "3.1.1");
  const [mqttTransport, setMqttTransport] = useState<"tcp" | "tls" | "ws" | "wss">(preferences.mqttTransport ?? "tcp");
  const [sseAutoReconnect, setSseAutoReconnect] = useState(preferences.sseAutoReconnect !== false);
  const [graphqlSubActive, setGraphqlSubActive] = useState(false);
  const [scriptPre, setScriptPre] = useState("");
  const [scriptPost, setScriptPost] = useState("");
  const [scriptOutput, setScriptOutput] = useState("");
  const [loadTestUrl, setLoadTestUrl] = useState("");
  const [loadTestConcurrency, setLoadTestConcurrency] = useState(10);
  const [loadTestDuration, setLoadTestDuration] = useState(10000);
  const [loadTestResult, setLoadTestResult] = useState<any>(null);
  const [vaultKey, setVaultKey] = useState("");
  const [vaultValue, setVaultValue] = useState("");
  const [oauthGrant, setOauthGrant] = useState<"pkce" | "client_credentials">(preferences.oauthGrant === "client_credentials" ? "client_credentials" : "pkce");
  const [oauthAuthorizationUrl, setOauthAuthorizationUrl] = useState(preferences.oauthAuthorizationUrl ?? "");
  const [oauthTokenUrl, setOauthTokenUrl] = useState(preferences.oauthTokenUrl ?? "");
  const [oauthClientId, setOauthClientId] = useState(preferences.oauthClientId ?? "");
  const [oauthClientSecret, setOauthClientSecret] = useState("");
  const [oauthRedirectUri, setOauthRedirectUri] = useState(preferences.oauthRedirectUri ?? "http://127.0.0.1:53682/callback");
  const [oauthScopes, setOauthScopes] = useState(preferences.oauthScopes ?? "openid profile");
  const [oauthCode, setOauthCode] = useState("");
  const [oauthExpectedState, setOauthExpectedState] = useState("");
  const [oauthReturnedState, setOauthReturnedState] = useState("");
  const [oauthVerifier, setOauthVerifier] = useState("");
  const [oauthRefreshToken, setOauthRefreshToken] = useState("");
  const [oauthAuthUrl, setOauthAuthUrl] = useState("");
  const [wsSubprotocol, setWsSubprotocol] = useState("");
  const [wsConnected, setWsConnected] = useState(false);
  const [wsStatus, setWsStatus] = useState("Disconnected");
  const [wsMessage, setWsMessage] = useState("{\n  \"type\": \"hello\"\n}");
  const [wsEncoding, setWsEncoding] = useState<"text" | "hex">("text");
  const [protocolSessionId, setProtocolSessionId] = useState<string | null>(null);
  const protocolSessionRef = useRef<string | null>(null);
  const graphqlPendingRef = useRef<{ sessionId: string; query: string; subscribed: boolean } | null>(null);
  const [protocolEvents, setProtocolEvents] = useState<ProtocolEvent[]>([]);
  const [mqttTopic, setMqttTopic] = useState("devices/+/telemetry");
  const [mqttPublishTopic, setMqttPublishTopic] = useState("devices/device-01/command");
  const [mqttPayload, setMqttPayload] = useState("{\n  \"temperature\": 23.5\n}");
  const [mqttQos, setMqttQos] = useState(preferences.mqttQos ?? 0);
  const [mqttRetain, setMqttRetain] = useState(preferences.mqttRetain === true);
  const [mqttEncoding, setMqttEncoding] = useState<"text" | "hex">(preferences.mqttEncoding === "hex" ? "hex" : "text");
  const [mqttContentType, setMqttContentType] = useState("application/json");
  const [mqttPayloadFormat, setMqttPayloadFormat] = useState(true);
  const [mqttMessageExpiry, setMqttMessageExpiry] = useState(300);
  const [mqttUsername, setMqttUsername] = useState("");
  const [mqttPassword, setMqttPassword] = useState("");
  const [mqttClientId, setMqttClientId] = useState(() => preferences.mqttClientId ?? `wirebench-${crypto.randomUUID().slice(0, 8)}`);
  const [mqttKeepAlive, setMqttKeepAlive] = useState(preferences.mqttKeepAlive ?? 30);
  const [socketPayload, setSocketPayload] = useState("Hello from Wirebench");
  const [socketEncoding, setSocketEncoding] = useState<"text" | "hex">("text");
  const [sseLastEventId, setSseLastEventId] = useState("");
  const [authType, setAuthType] = useState(preferences.authType ?? "none");
  const [authToken, setAuthToken] = useState("");
  const [showAuthToken, setShowAuthToken] = useState(false);
  const [authUsername, setAuthUsername] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [apiKeyName, setApiKeyName] = useState(preferences.apiKeyName ?? "X-API-Key");
  const [apiKeyValue, setApiKeyValue] = useState("");
  const [envProfiles, setEnvProfiles] = useState<EnvironmentProfile[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("protopilot.environments.v1") || "null");
      if (Array.isArray(saved) && saved.length) return saved;
    } catch {}
    return [{ id: "local", name: "Local", json: localStorage.getItem("protopilot.environment.v1") || '{\n  "baseUrl": "https://api.example.com"\n}' }];
  });
  const [activeEnvId, setActiveEnvId] = useState(() => localStorage.getItem("protopilot.active-environment.v1") || "local");
  const [envEditorMode, setEnvEditorMode] = useState<"form" | "json">("form");
  const [envSearch, setEnvSearch] = useState("");
  const envVariables = envProfiles.find(env => env.id === activeEnvId)?.json ?? envProfiles[0]?.json ?? "{}";
  const setEnvVariables = (json: string) => setEnvProfiles(prev => prev.map(env => env.id === activeEnvId ? { ...env, json } : env));
  const envVariablesRef = useRef(envVariables);
  useEffect(() => { envVariablesRef.current = envVariables; }, [envVariables]);
  const [timeout, setTimeoutValue] = useState(Number.isFinite(preferences.timeout) ? preferences.timeout : 30000);
  const [insecureTls, setInsecureTls] = useState(preferences.insecureTls === true);
  const [sidebar, setSidebar] = useState("Collections");
  const [showImport, setShowImport] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [exportFormat, setExportFormat] = useState<"postman" | "hoppscotch" | "openapi" | "native">("postman");
  const [showWorkspace, setShowWorkspace] = useState(false);
  const [showProto, setShowProto] = useState(false);
  const [requestMenuId, setRequestMenuId] = useState<string | null>(null);
  const [draggingRequestId, setDraggingRequestId] = useState<string | null>(null);
  const [draggingTabId, setDraggingTabId] = useState<string | null>(null);
  const [dragOverTabId, setDragOverTabId] = useState<string | null>(null);
  const tabDragRef = useRef<{
    sourceId: string; pointerId: number; startX: number; startY: number;
    started: boolean; lastTargetId: string | null; lastPosition: "before" | "after" | null;
  } | null>(null);
  const suppressTabClickRef = useRef(false);
  const tabElementsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const tabRefCallbacksRef = useRef<Map<string, (element: HTMLDivElement | null) => void>>(new Map());
  const getTabElementRef = (id: string) => {
    const existing = tabRefCallbacksRef.current.get(id);
    if (existing) return existing;
    const callback = (element: HTMLDivElement | null) => {
      if (element) tabElementsRef.current.set(id, element);
      else {
        tabElementsRef.current.delete(id);
        tabRefCallbacksRef.current.delete(id);
      }
    };
    tabRefCallbacksRef.current.set(id, callback);
    return callback;
  };
  const tabRectsBeforeReorderRef = useRef<Map<string, DOMRect> | null>(null);
  const animateTabReorderRef = useRef(false);
  const tabAnimationsRef = useRef<Map<string, Animation>>(new Map());
  const pendingTabReorderRef = useRef<{ sourceId: string; targetId: string; position: "before" | "after" } | null>(null);
  const tabReorderFrameRef = useRef<number | null>(null);
  const reorderTabsRef = useRef<(sourceId: string, targetId: string, position: "before" | "after") => void>(() => {});
  const [toast, setToast] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const protoRef = useRef<HTMLInputElement>(null);
  const wsdlRef = useRef<HTMLInputElement>(null);
  const workspaceSnapshotRef = useRef<WorkspaceSnapshot>({ requests, folders, tabs: openTabs, activeTabId });
  const workspaceIdRef = useRef(workspaceId);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const sync = () => setSystemTheme(media.matches ? "light" : "dark");
    sync();
    media.addEventListener?.("change", sync);
    return () => media.removeEventListener?.("change", sync);
  }, []);
  useEffect(() => {
    void invoke<string>("vault_get", { key: "oauth.accessToken" }).then(token => {
      if (token) { setAuthToken(token); setAuthType("oauth2"); }
    }).catch(() => {});
    void invoke<string>("vault_get", { key: "oauth.refreshToken" }).then(token => {
      if (token) setOauthRefreshToken(token);
    }).catch(() => {});
  }, []);
  useEffect(() => {
    workspaceSnapshotRef.current = { requests, folders, tabs: openTabs, activeTabId };
    workspaceIdRef.current = workspaceId;
  }, [workspaceId, requests, folders, openTabs, activeTabId]);
  // Persist committed collection changes immediately; only draft-tab snapshots are debounced.
  useEffect(() => {
    try {
      const key = workspaceStorageKey(workspaceId);
      const previous = JSON.parse(localStorage.getItem(key) || "{}");
      localStorage.setItem(key, JSON.stringify({ ...previous, requests, folders }));
      localStorage.setItem(storeKey, JSON.stringify(requests));
      localStorage.setItem(activeWorkspaceKey, workspaceId);
    } catch (e) {
      setToast(lang === "fa" ? "ذخیره مجموعه انجام نشد؛ فضای ذخیره‌سازی پر است." : "Collection could not be saved. Local storage may be full.");
    }
  }, [workspaceId, requests, folders]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const snapshot = { requests, folders, tabs: openTabs, activeTabId };
        localStorage.setItem(workspaceStorageKey(workspaceId), JSON.stringify(snapshot));
        localStorage.setItem(activeWorkspaceKey, workspaceId);
      } catch (e) {
        setToast(lang === "fa" ? "ذخیره فضای کاری انجام نشد؛ فضای ذخیره‌سازی مرورگر پر است." : "Workspace could not be saved. Local storage may be full.");
      }
    }, 650);
    return () => window.clearTimeout(timer);
  }, [workspaceId, requests, folders, openTabs, activeTabId]);
  useEffect(() => {
    localStorage.setItem(workspaceListKey, JSON.stringify(workspaceList));
  }, [workspaceList]);
  useEffect(() => localStorage.setItem("protopilot.history.v1", JSON.stringify(history.slice(0, 100))), [history]);
  useEffect(() => {
    localStorage.setItem("protopilot.preferences.v1", JSON.stringify({
      lang, theme, zoom, density, accent, reduceMotion, timeout, insecureTls, grpcTls, socketTls, socketServerName,
      mqttVersion, mqttTransport, mqttKeepAlive, mqttClientId, mqttQos, mqttRetain, mqttEncoding,
      sseAutoReconnect, authType, apiKeyName, oauthGrant,
      oauthAuthorizationUrl, oauthTokenUrl, oauthClientId, oauthRedirectUri, oauthScopes
    }));
  }, [lang, theme, zoom, density, accent, reduceMotion, timeout, insecureTls, grpcTls, socketTls, socketServerName, mqttVersion, mqttTransport, mqttKeepAlive, mqttClientId, mqttQos, mqttRetain, mqttEncoding, sseAutoReconnect, authType, apiKeyName, oauthGrant, oauthAuthorizationUrl, oauthTokenUrl, oauthClientId, oauthRedirectUri, oauthScopes]);
  useEffect(() => {
    const flush = () => {
      try {
        localStorage.setItem(workspaceStorageKey(workspaceIdRef.current), JSON.stringify(workspaceSnapshotRef.current));
        localStorage.setItem(activeWorkspaceKey, workspaceIdRef.current);
      } catch {}
    };
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
    };
  }, []);
  useEffect(() => {
    if (envProfiles.length && !envProfiles.some(env => env.id === activeEnvId)) setActiveEnvId(envProfiles[0].id);
  }, [envProfiles, activeEnvId]);
  useEffect(() => {
    localStorage.setItem("protopilot.environments.v1", JSON.stringify(envProfiles));
    localStorage.setItem("protopilot.active-environment.v1", activeEnvId);
    localStorage.setItem("protopilot.environment.v1", envVariables);
  }, [envProfiles, activeEnvId, envVariables]);
  useEffect(() => {
    if (toast) { const t = setTimeout(() => setToast(""), 2200); return () => clearTimeout(t); }
  }, [toast]);
  useEffect(() => { protocolSessionRef.current = protocolSessionId; }, [protocolSessionId]);
  useEffect(() => {
    const finish = () => finishTabDrag();
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    return () => {
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
    };
  }, []);
  useLayoutEffect(() => {
    // Respect reduced motion immediately, including animations already in flight.
    if (reduceMotion) {
      tabAnimationsRef.current.forEach(animation => animation.cancel());
      tabAnimationsRef.current.clear();
      animateTabReorderRef.current = false;
      tabRectsBeforeReorderRef.current = null;
      return;
    }

    if (!animateTabReorderRef.current) return;
    animateTabReorderRef.current = false;
    const before = tabRectsBeforeReorderRef.current;
    tabRectsBeforeReorderRef.current = null;
    if (!before) return;

    tabElementsRef.current.forEach((element, id) => {
      const previous = before.get(id);
      if (!previous) return;

      // Retarget an in-flight animation from its current visual position.
      const runningAnimation = tabAnimationsRef.current.get(id);
      if (runningAnimation) {
        runningAnimation.cancel();
        tabAnimationsRef.current.delete(id);
      }

      const current = element.getBoundingClientRect();
      const dx = previous.left - current.left;
      const dy = previous.top - current.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;

      const animation = element.animate(
        [
          { transform: `translate3d(${dx}px, ${dy}px, 0)` },
          { transform: "translate3d(0, 0, 0)" }
        ],
        {
          duration: 340,
          easing: "cubic-bezier(0.22, 0.61, 0.36, 1)",
          fill: "none"
        }
      );
      tabAnimationsRef.current.set(id, animation);
      animation.onfinish = () => {
        if (tabAnimationsRef.current.get(id) === animation) {
          tabAnimationsRef.current.delete(id);
          animation.cancel();
        }
      };
    });
  }, [openTabs, reduceMotion]);

  useEffect(() => () => {
    tabAnimationsRef.current.forEach(animation => animation.cancel());
    tabAnimationsRef.current.clear();
    if (tabReorderFrameRef.current !== null) {
      window.cancelAnimationFrame(tabReorderFrameRef.current);
    }
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let unlistenOAuth: (() => void) | undefined;
    let mounted = true;
    listen<ProtocolEvent>("protocol-event", event => {
      const item = event.payload;
      if (protocolSessionRef.current && item.sessionId !== protocolSessionRef.current) return;
      setProtocolEvents(prev => [...prev.slice(-999), item]);
      if (item.kind === "error") setError(String(item.data?.message ?? "Protocol engine error"));
      if (item.protocol === "websocket" && item.kind === "connected") { setWsConnected(true); setWsStatus("Connected"); }
      if (item.protocol === "websocket" && item.kind === "message" && typeof item.data?.text === "string") {
        try {
          const message = JSON.parse(item.data.text);
          const pending = graphqlPendingRef.current;
          if (pending && pending.sessionId === item.sessionId && message.type === "connection_ack" && !pending.subscribed) {
            pending.subscribed = true;
            void invoke("websocket_send", { input: { sessionId: pending.sessionId, payload: JSON.stringify({
              id: "1", type: "subscribe", payload: JSON.parse(pending.query)
            }), encoding: "text" } }).catch(err => setError(String(err)));
            setWsStatus("GraphQL subscription active");
          } else if (pending && pending.sessionId === item.sessionId && message.type === "ping") {
            void invoke("websocket_send", { input: { sessionId: pending.sessionId, payload: JSON.stringify({ type: "pong", payload: message.payload ?? {} }), encoding: "text" } });
          }
        } catch {}
      }
      if (item.protocol === "websocket" && (item.kind === "disconnected" || item.kind === "closed")) {
        setWsConnected(false); setWsStatus("Disconnected");
        if (graphqlPendingRef.current?.sessionId === item.sessionId) graphqlPendingRef.current = null;
      }
    }).then(fn => { if (mounted) unlisten = fn; else fn(); }).catch(err => setError(String(err)));
    listen<any>("oauth-callback", event => {
      const payload = event.payload;
      if (payload?.code) setOauthCode(String(payload.code));
      if (payload?.state) setOauthReturnedState(String(payload.state));
      if (payload?.error) setError(`OAuth authorization failed: ${payload.error}`);
      else setToast("OAuth callback received. Exchange the code for an access token.");
    }).then(fn => { if (mounted) unlistenOAuth = fn; else fn(); }).catch(err => setError(String(err)));
    return () => { mounted = false; unlisten?.(); unlistenOAuth?.(); };
  }, []);

  const currentMethod = useMemo(() => {
    for (const service of protoInfo?.services ?? []) {
      if (service.name === selectedService) return service.methods.find(m => m.name === selectedMethod);
    }
    return undefined;
  }, [protoInfo, selectedService, selectedMethod]);

  const grpcBodyValue = useMemo(() => {
    try {
      const parsed = JSON.parse(active.body || (currentMethod?.clientStreaming ? "[{}]" : "{}"));
      if (currentMethod?.clientStreaming) return Array.isArray(parsed) ? parsed : [parsed];
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return currentMethod?.clientStreaming ? [{}] : {};
    }
  }, [active.body, currentMethod]);

  const updateGrpcValueAtPath = (
    path: Array<string | number>,
    value: unknown,
    oneof?: string | null,
    siblingFields?: ProtoField[]
  ) => {
    let rootValue: any;
    try { rootValue = JSON.parse(active.body || (currentMethod?.clientStreaming ? "[{}]" : "{}")); }
    catch { rootValue = currentMethod?.clientStreaming ? [{}] : {}; }

    if (currentMethod?.clientStreaming) {
      if (!Array.isArray(rootValue)) rootValue = [rootValue];
    } else if (!rootValue || typeof rootValue !== "object" || Array.isArray(rootValue)) {
      rootValue = {};
    }

    let cursor = rootValue;
    for (let index = 0; index < path.length - 1; index++) {
      const part = path[index];
      const nextPart = path[index + 1];
      if (cursor[part] === undefined || cursor[part] === null || typeof cursor[part] !== "object") {
        cursor[part] = typeof nextPart === "number" ? [] : {};
      }
      cursor = cursor[part];
    }

    const last = path[path.length - 1];
    if (last === undefined) return;
    if (value === undefined) delete cursor[last];
    else cursor[last] = value;

    if (oneof && siblingFields) {
      for (const sibling of siblingFields) {
        if (sibling.oneof === oneof && sibling.jsonName !== String(last)) {
          delete cursor[sibling.jsonName];
        }
      }
    }

    update({ body: JSON.stringify(rootValue, null, 2) });
  };

  const defaultGrpcFieldValue = (field: ProtoField): unknown => {
    if (field.map) return {};
    if (field.repeated) return [];
    if (field.kind === "message") return {};
    if (field.kind === "bool") return false;
    if (field.kind === "enum") return field.enumValues[0] ?? "";
    if (["int64", "uint64", "sint64", "fixed64", "sfixed64"].includes(field.kind)) return "0";
    if (["int32", "uint32", "sint32", "fixed32", "sfixed32", "float", "double"].includes(field.kind)) return 0;
    if (field.kind === "bytes" || field.kind === "string") return "";
    return "";
  };

  const validateGrpcFields = (
    fields: ProtoField[],
    value: Record<string, unknown>,
    prefix = ""
  ): string[] => {
    const errors: string[] = [];
    const oneofSelections = new Map<string, string[]>();
    for (const field of fields) {
      const fieldValue = value?.[field.jsonName] ?? value?.[field.name];
      if (field.oneof && fieldValue !== undefined && fieldValue !== null) {
        const selected = oneofSelections.get(field.oneof) ?? [];
        selected.push(field.name);
        oneofSelections.set(field.oneof, selected);
      }
      const fieldPath = prefix ? `${prefix}.${field.name}` : field.name;
      if (field.required && (fieldValue === undefined || fieldValue === null)) {
        errors.push(`${fieldPath} is required`);
        continue;
      }
      if (fieldValue === undefined || fieldValue === null) continue;
      if (field.map) {
        if (typeof fieldValue !== "object" || Array.isArray(fieldValue)) errors.push(`${fieldPath} must be an object/map`);
      } else if (field.repeated) {
        if (!Array.isArray(fieldValue)) errors.push(`${fieldPath} must be an array`);
        else if (field.kind === "message" && field.fields.length) {
          fieldValue.forEach((item, index) => {
            errors.push(...validateGrpcFields(field.fields, item as Record<string, unknown>, `${fieldPath}[${index}]`));
          });
        }
      } else if (field.kind === "message" && field.fields.length && typeof fieldValue === "object" && !Array.isArray(fieldValue)) {
        errors.push(...validateGrpcFields(field.fields, fieldValue as Record<string, unknown>, fieldPath));
      }
    }
    for (const [group, selected] of oneofSelections) {
      if (selected.length > 1) errors.push(`Only one field can be set in oneof '${group}' (${selected.join(", ")})`);
    }
    return errors;
  };

  const renderGrpcScalarInput = (
    field: ProtoField,
    value: unknown,
    path: Array<string | number>,
    siblingFields: ProtoField[]
  ) => {
    const updateValue = (next: unknown) =>
      updateGrpcValueAtPath(path, next, field.oneof, siblingFields);

    if (field.kind === "bool") {
      return <select value={value === undefined ? "" : String(value)} onChange={event => updateValue(event.target.value === "" ? undefined : event.target.value === "true")}>
        <option value="">{t("Unset")}</option><option value="true">true</option><option value="false">false</option>
      </select>;
    }
    if (field.kind === "enum") {
      return <select value={value === undefined ? "" : String(value)} onChange={event => updateValue(event.target.value || undefined)}>
        <option value="">Select {field.typeName?.split(".").pop() ?? "enum"}</option>
        {field.enumValues.map(option => <option key={option} value={option}>{option}</option>)}
      </select>;
    }
    const isInteger = ["int32", "int64", "uint32", "uint64", "sint32", "sint64", "fixed32", "fixed64", "sfixed32", "sfixed64"].includes(field.kind);
    const is64Bit = ["int64", "uint64", "sint64", "fixed64", "sfixed64"].includes(field.kind);
    const isFloat = field.kind === "float" || field.kind === "double";
    const draftKey = path.join(".");
    const displayedValue = grpcFieldDrafts[draftKey] ?? (value === undefined || value === null ? "" : String(value));
    return <input
      dir="auto"
      type={isInteger || isFloat ? "text" : "text"}
      inputMode={isInteger ? "numeric" : isFloat ? "decimal" : "text"}
      value={displayedValue}
      placeholder={field.kind === "bytes" ? t("Base64 encoded bytes") : field.kind}
      onChange={event => {
        const raw = event.target.value;
        setGrpcFieldDrafts(prev => ({ ...prev, [draftKey]: raw }));
        if (raw === "") { updateValue(undefined); return; }
        if (is64Bit || !isInteger && !isFloat || field.kind === "bytes") updateValue(raw);
        else {
          const parsed = Number(raw);
          if (Number.isFinite(parsed)) updateValue(parsed);
        }
      }}
      onBlur={() => setGrpcFieldDrafts(prev => {
        if (prev[draftKey] === undefined) return prev;
        const next = { ...prev }; delete next[draftKey]; return next;
      })}
    />;
  };

  const renderGrpcJsonField = (
    value: unknown,
    path: Array<string | number>,
    onValue: (next: unknown) => void,
    placeholder = "{}"
  ) => {
    const draftKey = path.join(".");
    const displayedValue = grpcFieldDrafts[draftKey] ??
      (value === undefined ? "" : JSON.stringify(value, null, 2));
    return <textarea
      dir="ltr"
      spellCheck={false}
      value={displayedValue}
      placeholder={placeholder}
      onChange={event => {
        const raw = event.target.value;
        setGrpcFieldDrafts(prev => ({ ...prev, [draftKey]: raw }));
        if (!raw.trim()) { onValue(undefined); return; }
        try {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) onValue(parsed);
        } catch {}
      }}
      onBlur={() => setGrpcFieldDrafts(prev => {
        if (prev[draftKey] === undefined) return prev;
        const next = { ...prev }; delete next[draftKey]; return next;
      })}
    />;
  };

  const renderGrpcField = (
    field: ProtoField,
    parentValue: Record<string, any>,
    parentPath: Array<string | number>,
    siblingFields: ProtoField[]
  ): ReactNode => {
    const value = parentValue?.[field.jsonName] ?? parentValue?.[field.name];
    const path = [...parentPath, field.jsonName];
    const label = field.name;
    const typeLabel = field.map
      ? `map<${field.mapKeyType ?? "string"}, ${field.mapValueType ?? "unknown"}>`
      : field.repeated ? `repeated ${field.kind}`
      : field.typeName ?? field.kind;

    if (field.repeated) {
      const items = Array.isArray(value) ? value : [];
      const itemField: ProtoField = { ...field, repeated: false, map: false, oneof: null };
      return <div className="grpc-field grpc-repeated" key={path.join(".")}>
        <div className="grpc-field-heading">
          <span>{label}{field.required && <b className="grpc-required">{t("Required")}</b>}</span>
          <small>{typeLabel}</small>
          <button type="button" className="secondary-btn" onClick={() => updateGrpcValueAtPath(path, [...items, defaultGrpcFieldValue(itemField)])}><Plus size={12}/> {t("Add")}</button>
        </div>
        {items.length === 0 && <div className="grpc-field-empty">{t("No items. Add an item to include this field.")}</div>}
        {items.map((item, index) => <div className="grpc-array-item" key={`${path.join(".")}-${index}`}>
          <div className="grpc-array-item-title"><span>#{index + 1}</span><button type="button" className="icon-btn tiny" onClick={() => updateGrpcValueAtPath(path, items.filter((_, itemIndex) => itemIndex !== index))}><Trash2 size={12}/></button></div>
          {itemField.kind === "message" && itemField.fields.length
            ? <div className="grpc-nested-fields">{itemField.fields.map(child => renderGrpcField(child, (item ?? {}) as Record<string, any>, [...path, index], itemField.fields))}</div>
            : itemField.kind === "message"
              ? renderGrpcJsonField(item, [...path, index], next => updateGrpcValueAtPath([...path, index], next))
              : renderGrpcScalarInput(itemField, item, [...path, index], itemField.fields)}
        </div>)}
      </div>;
    }

    if (field.map) {
      return <label className="grpc-field" key={path.join(".")}>
        <span className="grpc-field-heading"><span>{label}{field.required && <b className="grpc-required">{t("Required")}</b>}</span><small>{typeLabel}</small></span>
        {renderGrpcJsonField(value, path, next => updateGrpcValueAtPath(path, next, field.oneof, siblingFields), '{\n  "key": "value"\n}') }
      </label>;
    }

    if (field.kind === "message") {
      if (!field.fields.length) {
        return <label className="grpc-field" key={path.join(".")}>
          <span className="grpc-field-heading"><span>{label}{field.required && <b className="grpc-required">{t("Required")}</b>}</span><small>{typeLabel}</small></span>
          {renderGrpcJsonField(value, path, next => updateGrpcValueAtPath(path, next, field.oneof, siblingFields))}
        </label>;
      }
      return <fieldset className="grpc-message-field" key={path.join(".")}>
        <legend>{label} <small>{typeLabel}</small>{field.required && <b className="grpc-required">{t("Required")}</b>}{field.oneof && <i className="grpc-oneof-tag">{field.oneof}</i>}</legend>
        {field.oneof && <div className="grpc-oneof-note">{lang === "fa" ? `گروه Oneof: ${field.oneof} — فقط یک فیلد را انتخاب کنید.` : `Oneof group: ${field.oneof} — choose only one field.`}</div>}
        <div className="grpc-nested-fields">{field.fields.map(child => renderGrpcField(child, (value ?? {}) as Record<string, any>, path, field.fields))}</div>
      </fieldset>;
    }

    return <label className="grpc-field" key={path.join(".")}>
      <span className="grpc-field-heading">
        <span>{label}{field.required && <b className="grpc-required">{t("Required")}</b>}{field.oneof && <i className="grpc-oneof-tag">{field.oneof}</i>}</span>
        <small>{typeLabel}</small>
      </span>
      {renderGrpcScalarInput(field, value, path, siblingFields)}
    </label>;
  };

  const selectGrpcMethod = (serviceName: string, methodName: string) => {
    const method = protoInfo?.services.find(service => service.name === serviceName)?.methods.find(item => item.name === methodName);
    const config = (active.protocolConfig as any) ?? {};
    const grpc = config.grpc ?? {};
    const requestBodies: Record<string, string> = { ...(grpc.requestBodies ?? {}) };
    if (selectedService && selectedMethod) requestBodies[`${selectedService}/${selectedMethod}`] = active.body;
    const nextKey = `${serviceName}/${methodName}`;
    const nextBody = requestBodies[nextKey] ?? (method?.clientStreaming ? "[{}]" : "{}");
    setSelectedService(serviceName); setSelectedMethod(methodName);
    setGrpcBodyMode("form"); setGrpcFieldDrafts({}); setTab("Body");
    update({ protocol: "gRPC", body: nextBody, protocolConfig: { ...config, grpc: { ...grpc, selectedService: serviceName, selectedMethod: methodName, requestBodies } } });
  };

  const captureProtocolConfig = (): Record<string, unknown> => ({
    http: ((active.protocolConfig as any)?.http ?? {}),
    grpc: {
      protoSource, protoName, protoInfo, includeDir, selectedService, selectedMethod, grpcTls, reflectionMode,
      protoBundleId: ((active.protocolConfig as any)?.grpc?.protoBundleId ?? null),
      requestBodies: ((active.protocolConfig as any)?.grpc?.requestBodies ?? {})
    },
    mqtt: { version: mqttVersion, transport: mqttTransport, topic: mqttTopic, publishTopic: mqttPublishTopic, payload: mqttPayload, qos: mqttQos, retain: mqttRetain, encoding: mqttEncoding, contentType: mqttContentType, payloadFormat: mqttPayloadFormat, messageExpiry: mqttMessageExpiry, clientId: mqttClientId, keepAlive: mqttKeepAlive },
    websocket: { message: wsMessage, encoding: wsEncoding, subprotocol: wsSubprotocol },
    sse: { lastEventId: sseLastEventId, autoReconnect: sseAutoReconnect },
    socket: { payload: socketPayload, encoding: socketEncoding, tls: socketTls, serverName: socketServerName }
  });

  const restoreProtocolConfig = (request: ApiRequest) => {
    const config = (request.protocolConfig as any) ?? {};
    const grpc = config.grpc ?? {};
    setProtoSource(grpc.protoSource ?? ""); setProtoName(grpc.protoName ?? "");
    const savedProtoInfo = grpc.protoInfo ?? null;
    setProtoInfo(savedProtoInfo && !savedProtoInfo.descriptorSetBase64 && grpc.descriptorSetBase64
      ? { ...savedProtoInfo, descriptorSetBase64: grpc.descriptorSetBase64 }
      : savedProtoInfo);
    setIncludeDir(grpc.includeDir ?? "");
    setSelectedService(grpc.selectedService ?? ""); setSelectedMethod(grpc.selectedMethod ?? "");
    setGrpcTls(grpc.grpcTls === true); setReflectionMode(grpc.reflectionMode === true);
    const mqtt = config.mqtt ?? {};
    setMqttVersion(mqtt.version === "5.0" ? "5.0" : "3.1.1");
    setMqttTransport(mqtt.transport ?? "tcp"); setMqttTopic(mqtt.topic ?? "devices/+/telemetry");
    setMqttPublishTopic(mqtt.publishTopic ?? "devices/device-01/command"); setMqttPayload(mqtt.payload ?? "{}");
    setMqttQos(mqtt.qos ?? 0); setMqttRetain(mqtt.retain === true); setMqttEncoding(mqtt.encoding === "hex" ? "hex" : "text");
    setMqttContentType(mqtt.contentType ?? "application/json"); setMqttPayloadFormat(mqtt.payloadFormat !== false);
    setMqttMessageExpiry(mqtt.messageExpiry ?? 300); setMqttClientId(mqtt.clientId ?? `wirebench-${crypto.randomUUID().slice(0,8)}`);
    setMqttKeepAlive(mqtt.keepAlive ?? 30);
    const websocket = config.websocket ?? {};
    setWsMessage(websocket.message ?? "{\n  \"type\": \"hello\"\n}");
    setWsEncoding(websocket.encoding === "hex" ? "hex" : "text"); setWsSubprotocol(websocket.subprotocol ?? "");
    const sse = config.sse ?? {};
    setSseLastEventId(sse.lastEventId ?? ""); setSseAutoReconnect(sse.autoReconnect !== false);
    const socket = config.socket ?? {};
    setSocketPayload(socket.payload ?? "Hello from Wirebench"); setSocketEncoding(socket.encoding === "hex" ? "hex" : "text");
    setSocketTls(socket.tls === true); setSocketServerName(socket.serverName ?? "");
  };

  useEffect(() => {
    if (!protoSource.trim() || !protoInfo?.services?.length) return;
    const alreadyHasSchema = protoInfo.services.some(service =>
      service.methods.some(method => Array.isArray(method.inputFields))
    );
    const hasPortableDescriptor = typeof protoInfo.descriptorSetBase64 === "string" && protoInfo.descriptorSetBase64.length > 0;
    if (alreadyHasSchema && hasPortableDescriptor) return;
    let cancelled = false;
    void invoke<ProtoInfo>("inspect_proto", { protoSource, includeDir: includeDir || null })
      .then(refreshed => { if (!cancelled) setProtoInfo(refreshed); })
      .catch(error => { if (!cancelled) setError(String(error)); });
    return () => { cancelled = true; };
  }, [protoSource, includeDir, protoInfo]);

  useEffect(() => {
    const config = captureProtocolConfig();
    setOpenTabs(prev => prev.map(item => item.id === active.id && JSON.stringify(item.protocolConfig ?? {}) !== JSON.stringify(config)
      ? { ...item, protocolConfig: config } : item));
  }, [active.id, protoSource, protoName, protoInfo, includeDir, selectedService, selectedMethod, grpcTls, reflectionMode,
    mqttVersion, mqttTransport, mqttTopic, mqttPublishTopic, mqttPayload, mqttQos, mqttRetain, mqttEncoding, mqttContentType,
    mqttPayloadFormat, mqttMessageExpiry, mqttClientId, mqttKeepAlive, wsMessage, wsEncoding, wsSubprotocol,
    sseLastEventId, sseAutoReconnect, socketPayload, socketEncoding, socketTls, socketServerName]);

  const update = (patch: Partial<ApiRequest>) => {
    if (patch.url !== undefined || patch.protocol !== undefined) setConnectionTest(null);
    setActive(prev => {
    let next: ApiRequest = { ...prev, ...patch };
    if (protocol === "gRPC" && typeof patch.body === "string" && selectedService && selectedMethod && !patch.protocolConfig) {
      const config = (prev.protocolConfig as any) ?? {};
      const grpc = config.grpc ?? {};
      const requestBodies = { ...(grpc.requestBodies ?? {}), [`${selectedService}/${selectedMethod}`]: patch.body };
      next = { ...next, protocolConfig: { ...config, grpc: { ...grpc, requestBodies } } };
    }
    setOpenTabs(tabs => tabs.map(item => item.id === prev.id ? next : item));
    return next;
    });
  };

  const httpRequestConfig = ((active.protocolConfig as any)?.http ?? {}) as {
    bodyMode?: "none" | "raw" | "urlencoded" | "multipart";
    formFields?: HttpFormField[];
  };
  const httpBodyMode = httpRequestConfig.bodyMode ?? "raw";
  const httpFormFields: HttpFormField[] = Array.isArray(httpRequestConfig.formFields)
    ? httpRequestConfig.formFields : [];
  const updateHttpRequestConfig = (patch: Partial<typeof httpRequestConfig>) => {
    const current = ((active.protocolConfig as any)?.http ?? {}) as Record<string, unknown>;
    update({
      protocolConfig: {
        ...(active.protocolConfig ?? {}),
        http: { ...current, ...patch }
      }
    });
  };
  const addHttpFormField = (kind: "text" | "file" = "text") => {
    updateHttpRequestConfig({
      formFields: [...httpFormFields, {
        id: uid(), name: "", enabled: true, kind, value: "",
        ...(kind === "file" ? { contentType: "" } : {})
      }]
    });
  };
  const updateHttpFormField = (id: string, patch: Partial<HttpFormField>) => {
    updateHttpRequestConfig({
      formFields: httpFormFields.map(field => field.id === id ? { ...field, ...patch } : field)
    });
  };
  const removeHttpFormField = (id: string) => {
    updateHttpRequestConfig({ formFields: httpFormFields.filter(field => field.id !== id) });
  };
  const chooseHttpFormFile = async (field: HttpFormField) => {
    try {
      const selected = await openFileDialog({
        multiple: false,
        directory: false,
        title: lang === "fa" ? "انتخاب فایل برای Multipart" : "Choose multipart file"
      });
      if (typeof selected !== "string") return;
      const fileName = selected.split(/[\\/]/).filter(Boolean).pop() || "upload.bin";
      updateHttpFormField(field.id, { filePath: selected, fileName });
    } catch (error) {
      setError(String(error));
    }
  };

  const saveActive = () => {
    const savedRequest = { ...active, protocol, preScript: scriptPre, postScript: scriptPost, protocolConfig: captureProtocolConfig() };
    setActive(savedRequest);
    setOpenTabs(prev => prev.map(item => item.id === savedRequest.id ? savedRequest : item));
    setRequests(prev => {
      const exists = prev.some(r => r.id === savedRequest.id);
      return exists ? prev.map(r => r.id === savedRequest.id ? savedRequest : r) : [savedRequest, ...prev];
    });
    setToast(t("Request saved"));
  };

  const flushWorkspaceNow = () => {
    const snapshot: WorkspaceSnapshot = { requests, folders, tabs: openTabs, activeTabId };
    workspaceSnapshotRef.current = snapshot;
    workspaceIdRef.current = workspaceId;
    try {
      localStorage.setItem(workspaceStorageKey(workspaceId), JSON.stringify(snapshot));
      localStorage.setItem(storeKey, JSON.stringify(requests));
      localStorage.setItem(activeWorkspaceKey, workspaceId);
    } catch {}
  };

  const resetRequestView = (request: ApiRequest) => {
    setActive(request);
    setActiveTabId(request.id);
    setProtocol(request.protocol);
    if (request.protocol === "gRPC") {
      setGrpcBodyMode("form");
      setGrpcFieldDrafts({});
      setTab("Body");
    }
    setResult(null); setGrpcResult(null); setProtocolEvents([]);
    setWsConnected(false); setWsStatus("Disconnected");
    setScriptPre(request.preScript || ""); setScriptPost(request.postScript || ""); setScriptOutput("");
    restoreProtocolConfig(request);
    setError(""); setRequestMenuId(null);
  };

  const newRequest = () => {
    if (protocolSessionId) void stopProtocol();
    const request: ApiRequest = { ...initial, id: uid(), name: "New request", headers: [...initial.headers], createdAt: Date.now(), folderId: null };
    setOpenTabs(prev => [...prev, request]);
    resetRequestView(request);
  };

  const openRequest = (request: ApiRequest) => {
    if (protocolSessionId) void stopProtocol();
    const existingDraft = openTabs.find(item => item.id === request.id);
    const target = existingDraft ?? request;
    if (!existingDraft) setOpenTabs(prev => [...prev, request]);
    resetRequestView(target);
  };

  const activateTab = (id: string) => {
    const request = openTabs.find(item => item.id === id);
    if (!request) return;
    if (protocolSessionId) void stopProtocol();
    resetRequestView(request);
  };

  const closeTab = (id: string) => {
    const closing = openTabs.find(item => item.id === id);
    if (!closing) return;
    const savedVersion = requests.find(item => item.id === id);
    const isDirty = !savedVersion || JSON.stringify(savedVersion) !== JSON.stringify(closing);
    if (isDirty && !window.confirm(lang === "fa" ? "این تب تغییرات ذخیره‌نشده دارد. با بستن تب، تغییرات از بین می‌روند. ادامه می‌دهی؟" : "This tab has unsaved changes. Closing it will discard those changes. Continue?")) return;
    const nextTabs = openTabs.filter(item => item.id !== id);
    if (!nextTabs.length) {
      const blank: ApiRequest = { ...initial, id: uid(), name: "New request", headers: [...initial.headers], createdAt: Date.now() };
      setOpenTabs([blank]);
      if (activeTabId === id) resetRequestView(blank);
      return;
    }
    setOpenTabs(nextTabs);
    if (activeTabId === id) {
      const oldIndex = openTabs.findIndex(item => item.id === id);
      const next = nextTabs[Math.max(0, Math.min(oldIndex - 1, nextTabs.length - 1))];
      resetRequestView(next);
    }
  };

  const reorderTabs = (sourceId: string, targetId: string, position: "before" | "after" = "after") => {
    if (!sourceId || !targetId || sourceId === targetId) return;
    if (!reduceMotion) {
      const before = new Map<string, DOMRect>();
      tabElementsRef.current.forEach((element, id) => before.set(id, element.getBoundingClientRect()));
      tabRectsBeforeReorderRef.current = before;
      animateTabReorderRef.current = true;
    }
    setOpenTabs(prev => {
      const from = prev.findIndex(item => item.id === sourceId);
      if (from < 0) {
        animateTabReorderRef.current = false;
        tabRectsBeforeReorderRef.current = null;
        return prev;
      }
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      const targetIndex = next.findIndex(item => item.id === targetId);
      if (targetIndex < 0) {
        animateTabReorderRef.current = false;
        tabRectsBeforeReorderRef.current = null;
        return prev;
      }
      next.splice(targetIndex + (position === "after" ? 1 : 0), 0, moved);
      if (next.every((item, index) => item.id === prev[index]?.id)) {
        animateTabReorderRef.current = false;
        tabRectsBeforeReorderRef.current = null;
        return prev;
      }
      return next;
    });
  };
  reorderTabsRef.current = reorderTabs;

  const beginTabDrag = (event: ReactPointerEvent<HTMLButtonElement>, requestId: string) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    tabDragRef.current = {
      sourceId: requestId, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY,
      started: false, lastTargetId: null, lastPosition: null
    };
  };

  const handleTabStripPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = tabDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.started) {
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 5) return;
      drag.started = true;
      setDraggingTabId(drag.sourceId);
      suppressTabClickRef.current = true;
    }
    const stripBounds = event.currentTarget.getBoundingClientRect();
    const stripIsRtl = window.getComputedStyle(event.currentTarget).direction === "rtl";
    if (event.clientX < stripBounds.left + 28) event.currentTarget.scrollBy({ left: stripIsRtl ? 16 : -16, behavior: "auto" });
    else if (event.clientX > stripBounds.right - 28) event.currentTarget.scrollBy({ left: stripIsRtl ? -16 : 16, behavior: "auto" });

    const targetElement = (event.target as HTMLElement).closest<HTMLElement>("[data-wirebench-tab-id]");
    const targetId = targetElement?.dataset.wirebenchTabId;
    if (!targetElement || !targetId || targetId === drag.sourceId) {
      drag.lastTargetId = null;
      drag.lastPosition = null;
      setDragOverTabId(null);
      pendingTabReorderRef.current = null;
      if (tabReorderFrameRef.current !== null) {
        window.cancelAnimationFrame(tabReorderFrameRef.current);
        tabReorderFrameRef.current = null;
      }
      return;
    }
    const bounds = targetElement.getBoundingClientRect();
    const isRtl = window.getComputedStyle(event.currentTarget).direction === "rtl";
    const pointerOnVisualStart = event.clientX < bounds.left + bounds.width / 2;
    const position: "before" | "after" = (isRtl ? !pointerOnVisualStart : pointerOnVisualStart) ? "before" : "after";
    if (drag.lastTargetId === targetId && drag.lastPosition === position) return;
    drag.lastTargetId = targetId;
    drag.lastPosition = position;
    setDragOverTabId(targetId);

    // Coalesce high-frequency pointer events to at most one reorder per frame.
    pendingTabReorderRef.current = { sourceId: drag.sourceId, targetId, position };
    if (tabReorderFrameRef.current === null) {
      tabReorderFrameRef.current = window.requestAnimationFrame(() => {
        tabReorderFrameRef.current = null;
        const pending = pendingTabReorderRef.current;
        pendingTabReorderRef.current = null;
        if (pending) reorderTabsRef.current(pending.sourceId, pending.targetId, pending.position);
      });
    }
  };

  const finishTabDrag = () => {
    // Flush the final hover target on pointer-up so the last move is never lost.
    if (tabReorderFrameRef.current !== null) {
      window.cancelAnimationFrame(tabReorderFrameRef.current);
      tabReorderFrameRef.current = null;
    }
    const pending = pendingTabReorderRef.current;
    pendingTabReorderRef.current = null;
    if (pending) reorderTabsRef.current(pending.sourceId, pending.targetId, pending.position);

    const didMove = tabDragRef.current?.started === true;
    if (didMove) {
      suppressTabClickRef.current = true;
      window.setTimeout(() => { suppressTabClickRef.current = false; }, 0);
    }
    tabDragRef.current = null;
    setDraggingTabId(null);
    setDragOverTabId(null);
  };

  const reorderRequests = (sourceId: string, targetId: string) => {
    if (!sourceId || sourceId === targetId) return;
    setRequests(prev => {
      const from = prev.findIndex(item => item.id === sourceId);
      const to = prev.findIndex(item => item.id === targetId);
      if (from < 0 || to < 0 || prev[from].folderId !== prev[to].folderId) return prev;
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  };

  const createFolder = () => {
    const name = window.prompt(lang === "fa" ? "نام پوشه جدید" : "New folder name");
    if (!name?.trim()) return;
    setFolders(prev => [...prev, { id: uid(), name: name.trim() }]);
  };
  const renameFolder = (folder: WorkspaceFolder) => {
    const name = window.prompt(lang === "fa" ? "نام پوشه" : "Folder name", folder.name);
    if (name?.trim()) setFolders(prev => prev.map(item => item.id === folder.id ? { ...item, name: name.trim() } : item));
  };
  const deleteFolder = (folder: WorkspaceFolder) => {
    if (!window.confirm(lang === "fa" ? `پوشه «${folder.name}» حذف شود؟ درخواست‌ها به ریشه منتقل می‌شوند.` : `Delete folder "${folder.name}"? Its requests will move to the root.`)) return;
    setFolders(prev => prev.filter(item => item.id !== folder.id));
    setRequests(prev => prev.map(item => item.folderId === folder.id ? { ...item, folderId: null } : item));
    setOpenTabs(prev => prev.map(item => item.folderId === folder.id ? { ...item, folderId: null } : item));
    if (active.folderId === folder.id) update({ folderId: null });
  };
  const moveRequestToFolder = (requestId: string, folderId: string) => {
    const normalized = folderId || null;
    setRequests(prev => prev.map(item => item.id === requestId ? { ...item, folderId: normalized } : item));
    setOpenTabs(prev => prev.map(item => item.id === requestId ? { ...item, folderId: normalized } : item));
    if (active.id === requestId) update({ folderId: normalized });
    setRequestMenuId(null);
  };
  const renameRequest = (request: ApiRequest) => {
    const currentDraft = openTabs.find(item => item.id === request.id) ?? request;
    const name = window.prompt(lang === "fa" ? "نام درخواست" : "Request name", currentDraft.name);
    if (!name?.trim()) return;
    const updatedDraft = { ...currentDraft, name: name.trim() };
    setRequests(prev => prev.map(item => item.id === request.id ? { ...item, name: name.trim() } : item));
    setOpenTabs(prev => prev.map(item => item.id === request.id ? updatedDraft : item));
    if (active.id === request.id) setActive(updatedDraft);
    setRequestMenuId(null);
  };
  const duplicateRequest = (request: ApiRequest) => {
    const source = openTabs.find(item => item.id === request.id) ?? request;
    const duplicate = { ...source, id: uid(), name: `${source.name} (copy)`, headers: source.headers.map(h => ({ ...h })), createdAt: Date.now() };
    setRequests(prev => [duplicate, ...prev]);
    setOpenTabs(prev => [...prev, duplicate]);
    resetRequestView(duplicate);
  };
  const duplicateTab = (requestId: string) => {
    const source = openTabs.find(item => item.id === requestId);
    if (!source) return;
    const duplicate: ApiRequest = { ...source, id: uid(), name: `${source.name || "Request"} (copy)`, headers: source.headers.map(header => ({ ...header })), protocolConfig: source.protocolConfig ? JSON.parse(JSON.stringify(source.protocolConfig)) : undefined, createdAt: Date.now() };
    setOpenTabs(prev => [...prev, duplicate]); resetRequestView(duplicate);
    setToast(lang === "fa" ? "تب کپی شد." : "Tab duplicated.");
  };

  const deleteRequest = (request: ApiRequest) => {
    if (!window.confirm(lang === "fa" ? `درخواست «${request.name}» حذف شود؟` : `Delete request "${request.name}"?`)) return;
    setRequests(prev => prev.filter(item => item.id !== request.id));
    const nextTabs = openTabs.filter(item => item.id !== request.id);
    setOpenTabs(nextTabs);
    setRequestMenuId(null);
    if (active.id === request.id) {
      const next = nextTabs[0] ?? { ...initial, id: uid(), headers: [...initial.headers], createdAt: Date.now() };
      if (!nextTabs.length) setOpenTabs([next]);
      resetRequestView(next);
    }
  };

  const workspaceName = workspaceList.find(item => item.id === workspaceId)?.name ?? "Personal workspace";
  const switchWorkspace = (id: string, flushCurrent = true) => {
    if (flushCurrent) flushWorkspaceNow();
    if (id === workspaceId) { setShowWorkspace(false); return; }
    if (protocolSessionId) void stopProtocol();
    const snapshot = readWorkspaceSnapshot(id);
    const nextRequests = snapshot?.requests ?? [];
    const nextTabs = snapshot?.tabs?.length ? snapshot.tabs : [nextRequests[0] ?? { ...initial, id: uid(), headers: [...initial.headers], createdAt: Date.now() }];
    const nextActiveId = snapshot?.activeTabId && nextTabs.some(item => item.id === snapshot.activeTabId) ? snapshot.activeTabId : nextTabs[0].id;
    const nextActive = nextTabs.find(item => item.id === nextActiveId) ?? nextTabs[0];
    setWorkspaceId(id); setRequests(nextRequests); setFolders(snapshot?.folders ?? []);
    setOpenTabs(nextTabs); setActiveTabId(nextActiveId); resetRequestView(nextActive);
    setShowWorkspace(false);
  };
  const createWorkspace = () => {
    flushWorkspaceNow();
    const name = window.prompt(lang === "fa" ? "نام فضای کاری جدید" : "New workspace name");
    if (!name?.trim()) return;
    const workspace = { id: uid(), name: name.trim() };
    const nextWorkspaces = [...workspaceList, workspace];
    setWorkspaceList(nextWorkspaces);
    try { localStorage.setItem(workspaceListKey, JSON.stringify(nextWorkspaces)); } catch {}
    const blank: ApiRequest = { ...initial, id: uid(), headers: [...initial.headers], createdAt: Date.now() };
    setWorkspaceId(workspace.id); setRequests([]); setFolders([]); setOpenTabs([blank]); setActiveTabId(blank.id); resetRequestView(blank);
    setShowWorkspace(false);
  };
  const renameWorkspace = () => {
    const name = window.prompt(lang === "fa" ? "نام فضای کاری" : "Workspace name", workspaceName);
    if (name?.trim()) {
      const next = workspaceList.map(item => item.id === workspaceId ? { ...item, name: name.trim() } : item);
      setWorkspaceList(next);
      try { localStorage.setItem(workspaceListKey, JSON.stringify(next)); } catch {}
    }
  };
  const deleteWorkspace = () => {
    flushWorkspaceNow();
    if (workspaceList.length <= 1) return;
    if (!window.confirm(lang === "fa" ? `فضای کاری «${workspaceName}» و اطلاعات آن حذف شود؟` : `Delete workspace "${workspaceName}" and its local data?`)) return;
    const deletedId = workspaceId;
    const remaining = workspaceList.filter(item => item.id !== deletedId);
    setWorkspaceList(remaining);
    try { localStorage.setItem(workspaceListKey, JSON.stringify(remaining)); } catch {}
    switchWorkspace(remaining[0].id, false);
    try { localStorage.removeItem(workspaceStorageKey(deletedId)); } catch {}
  };
  // Query parameter rows are derived from the URL. Their React identity must
  // not depend on the editable key/value text, otherwise typing changes the
  // key prop and remounts the input on every keystroke (losing focus).
  const queryParams = useMemo(() => {
    try { return Array.from(new URL(active.url).searchParams.entries()).map(([key, value]) => ({ key, value })); }
    catch { return []; }
  }, [active.url]);
  const mutateQueryParam = (index: number, patch: { key?: string; value?: string } | null) => {
    try {
      const parsed = new URL(active.url);
      const entries = Array.from(parsed.searchParams.entries());
      const next = patch === null ? entries.filter((_, i) => i !== index) : entries.map((item, i) => i === index ? [patch.key ?? item[0], patch.value ?? item[1]] as [string,string] : item);
      parsed.search = "";
      next.forEach(([key, value]) => parsed.searchParams.append(key, value));
      update({ url: parsed.toString() });
    } catch { setError(lang === "fa" ? "ابتدا یک URL معتبر وارد کنید." : "Enter a valid URL before editing query parameters."); }
  };
  const addQueryParam = () => {
    try {
      const parsed = new URL(active.url);
      parsed.searchParams.append("key", "value");
      update({ url: parsed.toString() });
    } catch { setError(lang === "fa" ? "ابتدا یک URL معتبر وارد کنید." : "Enter a valid URL before adding query parameters."); }
  };

  const updateHeader = (index: number, patch: Partial<Header>) => {
    const next = [...active.headers]; next[index] = { ...next[index], ...patch }; update({ headers: next });
  };
  const addHeader = () => update({ headers: [...active.headers, { key: "", value: "", enabled: true }] });
  const removeHeader = (index: number) => update({ headers: active.headers.filter((_, i) => i !== index) });

  const resolveVariables = (value: string) => {
    let variables: Record<string, unknown> = {};
    try { variables = JSON.parse(envVariablesRef.current); } catch { return value; }
    return value.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (match, key: string) => {
      const resolved = variables[key];
      return resolved === undefined || resolved === null ? match : String(resolved);
    });
  };

  const resolveSecure = async (value: string) => invoke<string>("vault_resolve_text", { value: resolveVariables(value) });
  const secureHeaders = async () => {
    const headers = buildAuthHeaders();
    return Promise.all(headers.map(async h => ({ ...h, key: await resolveSecure(h.key), value: await resolveSecure(h.value) })));
  };
  const runScript = async (script: string, request: any, response: any) => {
    if (!script.trim()) return;
    const output = await invoke<any>("run_test_script", {
      input: { script, request, response, environment: JSON.parse(envVariablesRef.current || "{}") }
    });
    if (output.environmentUpdates && Object.keys(output.environmentUpdates).length) {
      const current = JSON.parse(envVariablesRef.current || "{}");
      const next = JSON.stringify({ ...current, ...output.environmentUpdates }, null, 2);
      envVariablesRef.current = next;
      setEnvVariables(next);
    }
    setScriptOutput(output.ok ? `✓ ${output.result}` : `✕ ${output.error}`);
    if (!output.ok) throw new Error(`Test script failed: ${output.error}`);
  };

  const buildAuthHeaders = () => {
    const headers = active.headers.filter(h => h.enabled && h.key.trim()).map(h => ({ key: resolveVariables(h.key), value: resolveVariables(h.value), enabled: true }));
    if (authType === "bearer" && authToken) headers.push({ key: "Authorization", value: `Bearer ${resolveVariables(authToken)}`, enabled: true });
    if (authType === "basic") {
      const raw = new TextEncoder().encode(`${resolveVariables(authUsername)}:${resolveVariables(authPassword)}`);
      let binary = ""; raw.forEach(byte => binary += String.fromCharCode(byte));
      headers.push({ key: "Authorization", value: `Basic ${btoa(binary)}`, enabled: true });
    }
    if (authType === "apiKey" && apiKeyName.trim()) headers.push({ key: resolveVariables(apiKeyName.trim()), value: resolveVariables(apiKeyValue), enabled: true });
    if (authType === "oauth2" && authToken) headers.push({ key: "Authorization", value: `Bearer ${resolveVariables(authToken)}`, enabled: true });
    return headers;
  };

  const recordHistory = (statusCode?: number, elapsedMs?: number) => {
    const item: HistoryItem = {
      id: uid(), name: active.name, protocol, method: protocol === "gRPC" ? `${selectedService}/${selectedMethod}` : active.method,
      url: active.url, status: statusCode, elapsedMs, at: Date.now(), request: { ...active, protocol }
    };
    setHistory(prev => [item, ...prev].slice(0, 100));
  };

  const runConnectionTest = async () => {
    setConnectionTesting(true); setConnectionTest(null);
    try {
      let endpoint = await resolveSecure(active.url);
      if (protocol === "gRPC" && !endpoint.includes("://")) endpoint = `${grpcTls ? "grpcs" : "grpc"}://${endpoint}`;
      if (protocol === "MQTT" && !endpoint.includes("://")) endpoint = `${mqttTransport === "tls" ? "mqtts" : mqttTransport === "wss" ? "wss" : mqttTransport === "ws" ? "ws" : "mqtt"}://${endpoint}`;
      if (protocol === "WebSocket" && !endpoint.includes("://")) endpoint = `ws://${endpoint}`;
      const checked = await invoke<ConnectionTestResult>("test_connection", { input: {
        endpoint, protocol: protocol === "REST" ? "rest" : protocol.toLowerCase(),
        tls: protocol === "gRPC" ? grpcTls : protocol === "TCP" ? socketTls : protocol === "MQTT" ? (mqttTransport === "tls" || mqttTransport === "wss") : undefined,
        mqttVersion, mqttTransport, username: mqttUsername ? await resolveSecure(mqttUsername) : null,
        password: mqttPassword ? await resolveSecure(mqttPassword) : null,
        headers: (await secureHeaders()).filter(header => header.enabled && header.key.trim()).map(header => [header.key, header.value]),
        subprotocol: wsSubprotocol || null, timeoutMs: Math.min(timeout, 20000),
        insecureTls, rootCaPem: protocol === "gRPC" ? grpcRootCaPem || rootCaPem : rootCaPem,
        clientCertPem: clientCertPem || null, clientKeyPem: clientKeyPem || null
      }});
      setConnectionTest(checked);
      setToast(checked.status === "connected" ? (lang === "fa" ? "اتصال برقرار شد." : "Connection successful.") : checked.status === "unverified" ? (lang === "fa" ? "وضعیت مقصد UDP قابل تأیید نیست." : "Remote UDP reachability cannot be verified.") : (lang === "fa" ? "تست اتصال ناموفق بود." : "Connection test failed."));
    } catch (e) {
      setConnectionTest({ status: "failed", reachable: false, protocolSupported: false, message: String(e), host: "", port: 0, dnsMs: 0, connectMs: 0, handshakeMs: 0, totalMs: 0, resolvedAddresses: [] });
    } finally { setConnectionTesting(false); }
  };

  const runHttp = async () => {
    setLoading(true); setError(""); setResult(null); setGrpcResult(null);
    try {
      const preRequest = { method: active.method, url: active.url, headers: active.headers, body: active.body };
      await runScript(scriptPre, preRequest, {});
      const url = await resolveSecure(active.url);
      let body: string | null = await resolveSecure(active.body);
      const requestHeaders = await secureHeaders();
      let bodyMode: "none" | "raw" | "urlencoded" | "multipart" = protocol === "REST" ? httpBodyMode : "raw";
      let multipartFields: Array<{
        name: string; kind: "text" | "file"; value?: string; filePath?: string;
        fileName?: string; contentType?: string;
      }> = [];

      if (protocol === "GraphQL") {
        const graphqlSource = await resolveSecure(active.body || "{ __typename }");
        try {
          const envelope = JSON.parse(graphqlSource);
          body = envelope && typeof envelope === "object" && typeof envelope.query === "string"
            ? JSON.stringify(envelope, null, 2)
            : JSON.stringify({ query: graphqlSource }, null, 2);
        } catch {
          body = JSON.stringify({ query: graphqlSource }, null, 2);
        }
        bodyMode = "raw";
        if (!requestHeaders.some(h => h.enabled && h.key.toLowerCase() === "content-type")) {
          requestHeaders.push({ key: "Content-Type", value: "application/json", enabled: true });
        }
      } else if (protocol === "SOAP") {
        bodyMode = "raw";
        if (!requestHeaders.some(h => h.enabled && h.key.toLowerCase() === "content-type")) {
          requestHeaders.push({ key: "Content-Type", value: "text/xml; charset=utf-8", enabled: true });
        }
      } else if (protocol === "REST") {
        if (bodyMode === "none") {
          body = null;
        } else if (bodyMode === "urlencoded") {
          const pairs = await Promise.all(httpFormFields
            .filter(field => field.enabled && field.kind === "text" && field.name.trim())
            .map(async field => ({
              name: await resolveSecure(field.name),
              kind: "text" as const,
              value: await resolveSecure(field.value)
            })));
          multipartFields = pairs;
          body = null;
          if (!requestHeaders.some(h => h.enabled && h.key.toLowerCase() === "content-type")) {
            requestHeaders.push({ key: "Content-Type", value: "application/x-www-form-urlencoded; charset=utf-8", enabled: true });
          }
        } else if (bodyMode === "multipart") {
          body = null;
          multipartFields = await Promise.all(httpFormFields
            .filter(field => field.enabled && field.name.trim())
            .map(async field => ({
              name: await resolveSecure(field.name),
              kind: field.kind,
              ...(field.kind === "file"
                ? {
                    filePath: field.filePath,
                    fileName: field.fileName ? await resolveSecure(field.fileName) : undefined,
                    contentType: field.contentType ? await resolveSecure(field.contentType) : "application/octet-stream"
                  }
                : { value: await resolveSecure(field.value) })
            })));
        } else if (body && body.length > 0 &&
          !requestHeaders.some(h => h.enabled && h.key.toLowerCase() === "content-type")) {
          let contentType = "text/plain; charset=utf-8";
          try {
            JSON.parse(body);
            contentType = "application/json";
          } catch {}
          requestHeaders.push({ key: "Content-Type", value: contentType, enabled: true });
        }
      }

      const method = protocol === "GraphQL" || protocol === "SOAP" ? "POST" : active.method;
      // API testing tools must allow explicitly configured bodies for any HTTP method,
      // including GET/HEAD, because some private APIs and gateways rely on that behavior.
      const response = await invoke<HttpResult>("send_http", {
        input: {
          method,
          url,
          headers: requestHeaders.filter(h => h.enabled && h.key.trim()).map(h => [h.key, h.value]),
          body,
          bodyMode: bodyMode,
          multipartFields: bodyMode === "multipart" || bodyMode === "urlencoded" ? multipartFields : null,
          timeoutMs: timeout, insecureTls,
          clientCertPem: clientCertPem || null, clientKeyPem: clientKeyPem || null, rootCaPem: rootCaPem || null
        }
      });
      setResult(response);
      recordHistory(response.status, response.elapsedMs);
      await runScript(scriptPost, preRequest, { status: response.status, statusText: response.statusText, headers: response.headers, body: response.body, elapsedMs: response.elapsedMs });
      setResponseTab("Pretty");
    } catch (e) { setError(String(e)); }
    finally { setLoading(false); }
  };

  const runGrpc = async () => {
    if (!reflectionMode && (!protoSource || !selectedService || !selectedMethod)) {
      setError(t("Choose a service and method")); return;
    }
    setLoading(true); setError(""); setResult(null); setGrpcResult(null);
    try {
      const preRequest = { service: selectedService, method: selectedMethod, endpoint: active.url, body: active.body };
      await runScript(scriptPre, preRequest, {});
      let endpoint = await resolveSecure(active.url);
      if (reflectionMode) {
        if (endpoint.startsWith("grpc://")) endpoint = endpoint.replace(/^grpc:/, "http:");
        else if (endpoint.startsWith("grpcs://")) endpoint = endpoint.replace(/^grpcs:/, "https:");
        else if (!endpoint.includes("://")) endpoint = `${grpcTls ? "https" : "http"}://${endpoint}`;
      }
      const bodyText = await resolveSecure(active.body || (currentMethod?.clientStreaming ? "[{}]" : "{}"));
      if (currentMethod?.inputFields?.length) {
        let parsedPayload: any;
        try { parsedPayload = JSON.parse(bodyText); }
        catch (parseError) { throw new Error(`Invalid gRPC request JSON: ${String(parseError)}`); }
        const messages = currentMethod.clientStreaming
          ? (Array.isArray(parsedPayload) ? parsedPayload : [parsedPayload])
          : [parsedPayload];
        const validationErrors = messages.flatMap((message: any, index: number) => {
          const errors = validateGrpcFields(currentMethod.inputFields, message ?? {});
          return errors.map(error => currentMethod.clientStreaming ? `Message ${index + 1}: ${error}` : error);
        });
        if (validationErrors.length) {
          throw new Error(`Please complete the required gRPC fields:\n${validationErrors.join("\n")}`);
        }
      }
      const headers = await secureHeaders();
      const metadata = headers.map(h => [h.key, h.value] as [string,string]);
      const response = reflectionMode
        ? await invoke<any>("grpc_reflect_call", {
            input: { endpoint, service: selectedService, method: selectedMethod, body: JSON.parse(bodyText), headers: metadata, timeoutMs: timeout }
          })
        : await invoke<any>("send_grpc", {
            input: {
              endpoint: endpoint.replace(/^grpc(s)?:\/\//, ""),
              service: selectedService, method: selectedMethod, protoSource, includeDir: includeDir || null,
              descriptorSetBase64: protoInfo?.descriptorSetBase64 ?? (active.protocolConfig as any)?.grpc?.descriptorSetBase64 ?? null,
              body: bodyText, metadata, timeoutMs: timeout, tls: grpcTls,
              clientCertPem: clientCertPem || null, clientKeyPem: clientKeyPem || null, rootCaPem: grpcRootCaPem || rootCaPem || null
            }
          });
      setGrpcResult(response); recordHistory(200, response.elapsedMs);
      await runScript(scriptPost, preRequest, { status: 200, body: response.body, elapsedMs: response.elapsedMs, grpcStatus: response.grpcStatus ?? "OK" });
      setResponseTab("Pretty");
    } catch (e) { setError(String(e)); }
    finally { setLoading(false); }
  };

  const parseHostPort = (raw: string, defaultPort: number) => {
    const normalized = raw.includes("://") ? raw : `tcp://${raw}`;
    const parsed = new URL(normalized);
    if (!parsed.hostname) throw new Error("A hostname is required");
    return { host: parsed.hostname, port: Number(parsed.port || defaultPort), tls: ["mqtts:", "ssl:", "tls:", "grpcs:"].includes(parsed.protocol) };
  };

  const stopProtocol = async () => {
    if (!protocolSessionId) return;
    try {
      await invoke("protocol_session_stop", { sessionId: protocolSessionId });
      setProtocolSessionId(null);
      setGraphqlSubActive(false);
      graphqlPendingRef.current = null;
      setWsConnected(false);
      setWsStatus("Disconnected");
    } catch (e) { setError(String(e)); }
  };

  const connectMqtt = async () => {
    try {
      const resolvedUrl = await resolveSecure(active.url);
      const parsed = new URL(resolvedUrl.includes("://") ? resolvedUrl : `mqtt://${resolvedUrl}`);
      const scheme = parsed.protocol.toLowerCase();
      const transport: "tcp" | "tls" | "ws" | "wss" =
        scheme === "wss:" ? "wss" : scheme === "ws:" ? "ws" :
        scheme === "mqtts:" || scheme === "ssl:" ? "tls" : mqttTransport;
      const defaultPort = transport === "wss" ? 443 : transport === "ws" ? 80 : transport === "tls" ? 8883 : 1883;
      const port = Number(parsed.port || defaultPort);
      setError(""); setProtocolEvents([]);
      const common = {
        host: parsed.hostname, port, clientId: await resolveSecure(mqttClientId),
        username: mqttUsername ? await resolveSecure(mqttUsername) : null,
        password: mqttPassword ? await resolveSecure(mqttPassword) : null,
        keepAliveSecs: mqttKeepAlive, transport
      };
      const sessionId = mqttVersion === "5.0"
        ? await invoke<string>("mqtt5_connect", { input: { ...common, cleanStart: true } })
        : await invoke<string>("mqtt_connect", { input: { ...common, cleanSession: true, tls: transport === "tls" } });
      setProtocolSessionId(sessionId);
    } catch (e) { setError(String(e)); }
  };

  const subscribeMqtt = async () => {
    if (!protocolSessionId) return;
    try {
      const input = { sessionId: protocolSessionId, topic: await resolveSecure(mqttTopic), qos: mqttQos };
      await invoke(mqttVersion === "5.0" ? "mqtt5_subscribe" : "mqtt_subscribe", { input });
    } catch (e) { setError(String(e)); }
  };

  const publishMqtt = async () => {
    if (!protocolSessionId) return;
    try {
      const input = {
        sessionId: protocolSessionId, topic: await resolveSecure(mqttPublishTopic),
        payload: await resolveSecure(mqttPayload), qos: mqttQos, retain: mqttRetain, encoding: mqttEncoding,
        contentType: mqttVersion === "5.0" ? mqttContentType || null : null,
        payloadFormatIndicator: mqttVersion === "5.0" ? mqttPayloadFormat : null,
        messageExpirySecs: mqttVersion === "5.0" ? mqttMessageExpiry : null
      };
      if (mqttVersion === "5.0") await invoke("mqtt5_publish", { input });
      else await invoke("mqtt_publish", { input });
    } catch (e) { setError(String(e)); }
  };

  const connectSse = async () => {
    try {
      setError(""); setProtocolEvents([]);
      const sessionId = await invoke<string>("sse_start", { input: {
        url: await resolveSecure(active.url),
        headers: (await secureHeaders()).filter(h => h.enabled && h.key.trim()).map(h => [h.key, h.value]),
        lastEventId: await resolveSecure(sseLastEventId) || null,
        autoReconnect: sseAutoReconnect, maxReconnectDelayMs: 30000
      }});
      setProtocolSessionId(sessionId);
    } catch (e) { setError(String(e)); }
  };

  const connectSocket = async () => {
    try {
      const endpoint = parseHostPort(await resolveSecure(active.url), protocol === "TCP" ? 9000 : 9001);
      setError(""); setProtocolEvents([]);
      const sessionId = await invoke<string>("socket_connect", { input: {
        host: endpoint.host, port: endpoint.port, protocol: protocol.toLowerCase(),
        tls: protocol === "TCP" ? (socketTls || endpoint.tls) : false, serverName: socketServerName || null,
        rootCaPem: rootCaPem || null, clientCertPem: clientCertPem || null, clientKeyPem: clientKeyPem || null
      } });
      setProtocolSessionId(sessionId);
    } catch (e) { setError(String(e)); }
  };

  const sendSocketPayload = async () => {
    if (!protocolSessionId) return;
    try { await invoke("socket_send", { input: { sessionId: protocolSessionId, payload: await resolveSecure(socketPayload), encoding: socketEncoding } }); }
    catch (e) { setError(String(e)); }
  };

  const connectWebSocket = async (subprotocol = "") => {
    try {
      setError(""); setProtocolEvents([]); setWsStatus("Connecting");
      const sessionId = await invoke<string>("websocket_connect", { input: {
        url: await resolveSecure(active.url),
        headers: (await secureHeaders()).map(h => [h.key, h.value]),
        subprotocol: subprotocol || null
      }});
      setProtocolSessionId(sessionId);
    } catch (e) { setWsStatus("Error"); setError(String(e)); }
  };

  const handleSend = () => {
    if (protocol === "gRPC") return runGrpc();
    if (protocol === "MQTT") return protocolSessionId ? stopProtocol() : connectMqtt();
    if (protocol === "SSE") return protocolSessionId ? stopProtocol() : connectSse();
    if (protocol === "TCP" || protocol === "UDP") return protocolSessionId ? stopProtocol() : connectSocket();
    if (protocol === "WebSocket") return protocolSessionId ? stopProtocol() : connectWebSocket();
    return runHttp();
  };
  const sendWsMessage = async () => {
    if (!protocolSessionId) return;
    try { await invoke("websocket_send", { input: { sessionId: protocolSessionId, payload: await resolveSecure(wsMessage), encoding: wsEncoding } }); }
    catch (e) { setError(String(e)); }
  };

  const startGraphqlSubscription = async () => {
    try {
      setError(""); setProtocolEvents([]); setWsStatus("Connecting");
      let wsUrl = await resolveSecure(active.url);
      if (wsUrl.startsWith("https://")) wsUrl = wsUrl.replace(/^https:/, "wss:");
      if (wsUrl.startsWith("http://")) wsUrl = wsUrl.replace(/^http:/, "ws:");
      const sessionId = await invoke<string>("websocket_connect", {
        input: { url: wsUrl, headers: (await secureHeaders()).map(h => [h.key, h.value]), subprotocol: "graphql-transport-ws" }
      });
      const source = await resolveSecure(active.body);
      let subscriptionPayload: any = { query: source, variables: {} };
      try {
        const parsed = JSON.parse(source);
        if (parsed && typeof parsed === "object" && typeof parsed.query === "string") subscriptionPayload = parsed;
      } catch {}
      const query = JSON.stringify(subscriptionPayload);
      const connectionParams = Object.fromEntries((await secureHeaders()).map(h => [h.key, h.value]));
      setProtocolSessionId(sessionId); setGraphqlSubActive(true); setWsConnected(true);
      graphqlPendingRef.current = { sessionId, query, subscribed: false };
      await invoke("websocket_send", { input: { sessionId, payload: JSON.stringify({ type: "connection_init", payload: connectionParams }), encoding: "text" } });
      setWsStatus("Waiting for connection_ack");
    } catch (e) { setWsStatus("Error"); setError(String(e)); }
  };

  const loadReflection = async () => {
    setLoading(true); setError("");
    try {
      let endpoint = await resolveSecure(active.url);
      if (endpoint.startsWith("grpc://")) endpoint = endpoint.replace(/^grpc:/, "http:");
      else if (endpoint.startsWith("grpcs://")) endpoint = endpoint.replace(/^grpcs:/, "https:");
      else if (!endpoint.includes("://")) endpoint = `${grpcTls ? "https" : "http"}://${endpoint}`;
      const info = await invoke<ProtoInfo>("grpc_reflect_discover", { endpoint });
      setProtoInfo(info); setProtoSource(""); setProtoName("Server Reflection"); setReflectionMode(true);
      setGrpcBodyMode("form"); setTab("Body");
      const first = info.services[0];
      const firstMethod = first?.methods[0];
      const config = (active.protocolConfig as any) ?? {};
      const grpc = config.grpc ?? {};
      const requestBodies: Record<string, string> = { ...(grpc.requestBodies ?? {}) };
      if (selectedService && selectedMethod) requestBodies[`${selectedService}/${selectedMethod}`] = active.body;
      const firstKey = first && firstMethod ? `${first.name}/${firstMethod.name}` : "";
      const firstBody = firstKey && requestBodies[firstKey] ? requestBodies[firstKey] : firstMethod?.clientStreaming ? "[{}]" : "{}";
      setSelectedService(first?.name ?? "");
      setSelectedMethod(firstMethod?.name ?? "");
      setGrpcFieldDrafts({});
      update({ protocol: "gRPC", body: firstBody, protocolConfig: { ...config, grpc: {
        ...grpc,
        protoSource: "",
        protoName: "Server Reflection",
        protoInfo: info,
        includeDir: "",
        descriptorSetBase64: null,
        protoBundleId: null,
        selectedService: first?.name ?? "",
        selectedMethod: firstMethod?.name ?? "",
        reflectionMode: true,
        requestBodies
      } } });
      setToast(`Reflection: ${info.services.length} services discovered`);
    } catch (e) { setError(String(e)); }
    finally { setLoading(false); }
  };

  const prepareOAuth = async () => {
    try {
      const result = await invoke<any>("oauth_prepare_pkce", { input: {
        authorizationUrl: oauthAuthorizationUrl, clientId: oauthClientId, redirectUri: oauthRedirectUri,
        scopes: oauthScopes.split(/[ ,]+/).filter(Boolean)
      }});
      setOauthAuthUrl(result.authorizationUrl);
      setOauthExpectedState(result.state);
      setOauthVerifier(result.pkceVerifier);
      window.open(result.authorizationUrl, "_blank", "noopener,noreferrer");
      setToast("Authorization URL prepared. Complete login and paste the returned code and state.");
    } catch (e) { setError(String(e)); }
  };

  const exchangeOAuthCode = async () => {
    try {
      const token = await invoke<any>("oauth_exchange_code", { input: {
        tokenUrl: oauthTokenUrl, authorizationUrl: oauthAuthorizationUrl, clientId: oauthClientId,
        clientSecret: oauthClientSecret || null, redirectUri: oauthRedirectUri, code: oauthCode,
        expectedState: oauthExpectedState, returnedState: oauthReturnedState, pkceVerifier: oauthVerifier
      }});
      setAuthToken(token.accessToken); setAuthType("oauth2");
      await invoke("vault_set", { input: { key: "oauth.accessToken", value: token.accessToken } });
      setOauthRefreshToken(token.refreshToken || "");
      setToast("OAuth access token received");
      if (token.refreshToken) await invoke("vault_set", { input: { key: "oauth.refreshToken", value: token.refreshToken } });
    } catch (e) { setError(String(e)); }
  };

  const requestClientCredentials = async () => {
    try {
      const token = await invoke<any>("oauth_client_credentials", { input: {
        tokenUrl: oauthTokenUrl, authorizationUrl: oauthAuthorizationUrl || null,
        clientId: oauthClientId, clientSecret: oauthClientSecret,
        scopes: oauthScopes.split(/[ ,]+/).filter(Boolean)
      }});
      setAuthToken(token.accessToken); setAuthType("oauth2");
      await invoke("vault_set", { input: { key: "oauth.accessToken", value: token.accessToken } });
      setOauthRefreshToken(token.refreshToken || "");
      setToast("OAuth access token received");
      if (token.refreshToken) await invoke("vault_set", { input: { key: "oauth.refreshToken", value: token.refreshToken } });
    } catch (e) { setError(String(e)); }
  };

  const refreshOAuthToken = async () => {
    try {
      const token = await invoke<any>("oauth_refresh", { input: {
        tokenUrl: oauthTokenUrl, authorizationUrl: oauthAuthorizationUrl || "https://localhost/",
        clientId: oauthClientId, clientSecret: oauthClientSecret || null, refreshToken: oauthRefreshToken
      }});
      setAuthToken(token.accessToken); setAuthType("oauth2");
      await invoke("vault_set", { input: { key: "oauth.accessToken", value: token.accessToken } });
      setOauthRefreshToken(token.refreshToken || oauthRefreshToken);
      if (token.refreshToken) await invoke("vault_set", { input: { key: "oauth.refreshToken", value: token.refreshToken } });
      setToast("OAuth token refreshed");
    } catch (e) { setError(String(e)); }
  };

  const saveVaultSecret = async () => {
    try {
      await invoke("vault_set", { input: { key: vaultKey, value: vaultValue } });
      setVaultValue(""); setToast(`Secret '${vaultKey}' saved in the OS credential store`);
    } catch (e) { setError(String(e)); }
  };

  const loadVaultSecret = async () => {
    try { setVaultValue(await invoke<string>("vault_get", { key: vaultKey })); }
    catch (e) { setError(String(e)); }
  };
  const deleteVaultSecret = async () => {
    try { await invoke("vault_delete", { key: vaultKey }); setVaultValue(""); setToast(`Secret '${vaultKey}' deleted from the OS credential store`); }
    catch (e) { setError(String(e)); }
  };

  const runLoadTest = async () => {
    setLoading(true); setError(""); setLoadTestResult(null);
    try {
      const headers = await secureHeaders();
      const result = await invoke<any>("run_load_test", { input: {
        url: await resolveSecure(loadTestUrl || active.url), method: active.method,
        headers: headers.map(h => [h.key, h.value]), body: ["GET", "HEAD"].includes(active.method) ? null : await resolveSecure(active.body),
        concurrency: loadTestConcurrency, durationMs: loadTestDuration, timeoutMs: timeout
      }});
      setLoadTestResult(result);
    } catch (e) { setError(String(e)); }
    finally { setLoading(false); }
  };

  const addEnvironment = () => {
    const name = window.prompt("Environment name");
    if (!name?.trim()) return;
    const profile = { id: uid(), name: name.trim(), json: '{\n  "baseUrl": "https://api.example.com"\n}' };
    setEnvProfiles(prev => [...prev, profile]);
    setActiveEnvId(profile.id);
  };

  const readEnvironmentObject = (): Record<string, unknown> => {
    try { const parsed = JSON.parse(envVariables || "{}"); return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {}; }
    catch { return {}; }
  };
  const writeEnvironmentObject = (value: Record<string, unknown>) => setEnvVariables(JSON.stringify(value, null, 2));
  const updateEnvironmentField = (oldKey: string, key: string, rawValue: string, valueType: string) => {
    const values = readEnvironmentObject();
    if (oldKey !== key) delete values[oldKey];
    let value: unknown = rawValue;
    if (valueType === "number") { const parsed = Number(rawValue); value = rawValue.trim() === "" ? "" : Number.isFinite(parsed) ? parsed : rawValue; }
    else if (valueType === "boolean") value = rawValue === "true";
    else if (valueType === "json") { try { value = JSON.parse(rawValue); } catch { value = rawValue; } }
    values[key] = value; writeEnvironmentObject(values);
  };
  const addEnvironmentField = () => {
    const values = readEnvironmentObject();
    let key = "newVariable"; let suffix = 1;
    while (Object.prototype.hasOwnProperty.call(values, key)) key = `newVariable${suffix++}`;
    values[key] = ""; writeEnvironmentObject(values);
  };
  const removeEnvironmentField = (key: string) => { const values = readEnvironmentObject(); delete values[key]; writeEnvironmentObject(values); };
  const renameEnvironment = () => {
    const current = envProfiles.find(item => item.id === activeEnvId);
    if (!current) return;
    const name = window.prompt(lang === "fa" ? "نام محیط" : "Environment name", current.name);
    if (name?.trim()) setEnvProfiles(prev => prev.map(item => item.id === activeEnvId ? { ...item, name: name.trim() } : item));
  };


  const importWsdlFile = async (file?: File) => {
    if (!file) return;
    try {
      const xml = await file.text();
      const doc = new DOMParser().parseFromString(xml, "text/xml");
      if (doc.querySelector("parsererror")) throw new Error("WSDL XML could not be parsed.");
      const definitions = doc.getElementsByTagNameNS("*", "definitions")[0];
      if (!definitions) throw new Error("This XML does not contain a WSDL 1.1 definitions element.");
      const targetNamespace = definitions.getAttribute("targetNamespace") || "";
      const addresses = Array.from(doc.getElementsByTagNameNS("*", "address"));
      const address = addresses.find(el => el.getAttribute("location"))?.getAttribute("location") || "";
      if (!address) throw new Error("No SOAP address location was found in the WSDL.");
      const bindingOperations = Array.from(doc.getElementsByTagNameNS("*", "operation"))
        .filter(el => el.getElementsByTagNameNS("*", "operation").length > 0);
      const operations = bindingOperations.map(el => {
        const name = el.getAttribute("name") || "Operation";
        const soapOperation = el.getElementsByTagNameNS("*", "operation")[0];
        return { name, action: soapOperation?.getAttribute("soapAction") || "" };
      });
      const unique = Array.from(new Map(operations.map(op => [op.name, op])).values());
      if (!unique.length) throw new Error("No SOAP binding operations were found in this WSDL.");
      const soapNs = addresses[0]?.namespaceURI?.includes("soap12")
        ? "http://www.w3.org/2003/05/soap-envelope"
        : "http://schemas.xmlsoap.org/soap/envelope/";
      const imported: ApiRequest[] = unique.map(op => ({
        id: uid(), name: op.name, protocol: "SOAP", method: "POST", url: address,
        headers: [
          { key: "Content-Type", value: soapNs.includes("2003") ? "application/soap+xml; charset=utf-8" : "text/xml; charset=utf-8", enabled: true },
          ...(op.action ? [{ key: "SOAPAction", value: `"${op.action}"`, enabled: true }] : [])
        ],
        body: `<?xml version="1.0" encoding="UTF-8"?>\n<soap:Envelope xmlns:soap="${soapNs}" xmlns:tns="${targetNamespace}">\n  <soap:Header/>\n  <soap:Body>\n    <tns:${op.name}/>\n  </soap:Body>\n</soap:Envelope>`,
        createdAt: Date.now()
      }));
      setRequests(prev => [...imported, ...prev]);
      if (imported[0]) openRequest(imported[0]);
      setShowImport(false);
      setToast(`${imported.length} SOAP operations imported`);
    } catch (e) { setError(String(e)); }
  };

  const importFile = async (file?: File) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      let imported: ApiRequest[];
      if ((parsed.format === "wirebench-collection" || parsed.format === "protopilot-collection") && Array.isArray(parsed.requests)) {
        const folderMap = new Map<string, string>();
        const importedFolders = (parsed.folders ?? []).map((folder: WorkspaceFolder) => {
          const id = uid(); folderMap.set(folder.id, id); return { id, name: folder.name };
        });
        const allSourceRequests = [...parsed.requests, ...(Array.isArray(parsed.tabs) ? parsed.tabs : [])];
        const requestIdMap = new Map<string, string>();
        for (const request of allSourceRequests) if (request?.id && !requestIdMap.has(request.id)) requestIdMap.set(request.id, uid());
        const protoBundleMap = new Map<string, any>(
          (Array.isArray(parsed.protoBundles) ? parsed.protoBundles : [])
            .filter((bundle: any) => bundle && typeof bundle.id === "string")
            .map((bundle: any): [string, any] => [bundle.id, bundle])
        );
        const protoBundleByRequestId = new Map<string, any>();
        for (const bundle of protoBundleMap.values()) {
          for (const requestId of Array.isArray(bundle.requestIds) ? bundle.requestIds : []) {
            if (typeof requestId === "string") protoBundleByRequestId.set(requestId, bundle);
          }
        }
        const remapRequest = (request: ApiRequest): ApiRequest => {
          let protocolConfig = request.protocolConfig ? { ...request.protocolConfig } : undefined;
          const originalGrpc = (protocolConfig as any)?.grpc;
          const bundle = (originalGrpc?.protoBundleId ? protoBundleMap.get(originalGrpc.protoBundleId) : undefined)
            ?? protoBundleByRequestId.get(request.id);
          if (bundle) {
            const restoredProtoInfo = originalGrpc?.protoInfo ?? bundle.protoInfo;
            const restoredDescriptor = originalGrpc?.descriptorSetBase64
              ?? restoredProtoInfo?.descriptorSetBase64
              ?? bundle.descriptorSetBase64;
            protocolConfig = {
              ...(protocolConfig ?? {}),
              grpc: {
                ...bundle,
                ...originalGrpc,
                descriptorSetBase64: restoredDescriptor,
                protoInfo: restoredProtoInfo
                  ? { ...restoredProtoInfo, descriptorSetBase64: restoredProtoInfo.descriptorSetBase64 ?? restoredDescriptor }
                  : restoredProtoInfo
              }
            };
          }
          return {
            ...request, id: requestIdMap.get(request.id) ?? uid(),
            folderId: request.folderId ? folderMap.get(request.folderId) ?? null : null,
            headers: Array.isArray(request.headers) ? request.headers : [],
            protocolConfig, createdAt: Date.now()
          };
        };
        imported = parsed.requests.map(remapRequest);
        // JSON.parse produces `any`; keep the imported tab collection explicitly typed
        // so strict TypeScript does not infer an implicit-any callback parameter below.
        const importedTabs: ApiRequest[] = (Array.isArray(parsed.tabs) ? parsed.tabs : [])
          .map((request: ApiRequest) => remapRequest(request));
        setFolders(prev => [...prev, ...importedFolders]);
        if (Array.isArray(parsed.environments) && parsed.environments.length) {
          const environmentIdMap = new Map<string, string>();
          const importedEnvironments = parsed.environments.map((environment: EnvironmentProfile) => {
            const id = uid(); environmentIdMap.set(environment.id, id);
            return { ...environment, id, json: typeof environment.json === "string" ? environment.json : "{}" };
          });
          setEnvProfiles(prev => [...prev, ...importedEnvironments]);
          const restoredActiveEnvironment = environmentIdMap.get(parsed.activeEnvironmentId);
          if (restoredActiveEnvironment) setActiveEnvId(restoredActiveEnvironment);
        }
        setOpenTabs(prev => [...prev, ...importedTabs]);
        const selectedTab = importedTabs.find(tab => requestIdMap.get(parsed.activeTabId) === tab.id) ?? importedTabs[0];
        setRequests(prev => [...imported, ...prev]);
        if (selectedTab) resetRequestView(selectedTab);
        else if (imported[0]) openRequest(imported[0]);
      } else {
        imported = importCollection(text, file.name);
        setRequests(prev => [...imported, ...prev]);
        if (imported[0]) openRequest(imported[0]);
      }
      setShowImport(false);
      setToast(`${imported.length} ${t("requests imported")}`);
    } catch (e) { setError(String(e)); }
  };

  const exportAll = () => setShowExport(true);
  const performExport = async () => {
    let data: any;
    let filename = "wirebench-export.json";
    if (exportFormat === "postman") {
      const compatible = requests.filter(r => r.protocol === "REST");
      if (!compatible.length) { setError(lang === "fa" ? "درخواست REST برای خروجی Postman وجود ندارد." : "There are no REST requests to export as Postman."); return; }
      data = exportPostman(compatible); filename = "wirebench.postman_collection.json";
    } else if (exportFormat === "hoppscotch") {
      const compatible = requests.filter(r => ["REST", "GraphQL", "SOAP"].includes(r.protocol));
      if (!compatible.length) { setError(lang === "fa" ? "درخواست سازگار برای Hoppscotch وجود ندارد." : "There are no HTTP requests compatible with Hoppscotch."); return; }
      data = exportHoppscotch(compatible, workspaceName); filename = "wirebench.hoppscotch.json";
    } else if (exportFormat === "openapi") {
      const compatible = requests.filter(r => r.protocol === "REST");
      if (!compatible.length) { setError(lang === "fa" ? "درخواست REST برای خروجی OpenAPI وجود ندارد." : "There are no REST requests to export as OpenAPI."); return; }
      data = exportOpenApi(compatible, workspaceName); filename = "wirebench.openapi.json";
    } else {
      const hashProtoIdentity = (value: string) => {
        let hash = 2166136261;
        for (let index = 0; index < value.length; index++) {
          hash ^= value.charCodeAt(index);
          hash = Math.imul(hash, 16777619);
        }
        return (hash >>> 0).toString(16);
      };
      const getProtoBundleKey = (request: ApiRequest, grpc: any, descriptorSetBase64: string | null) =>
        String(grpc.protoBundleId ?? `request:${request.id}:${hashProtoIdentity(`${grpc.protoName ?? ""}\u0000${grpc.protoSource ?? ""}\u0000${descriptorSetBase64 ?? ""}`)}`);

      const protoBundleMap = new Map<string, any>();
      for (const request of [...requests, ...openTabs]) {
        const grpc = (request.protocolConfig as any)?.grpc;
        if (!grpc || (!grpc.protoSource && !grpc.protoInfo && !grpc.descriptorSetBase64)) continue;
        const descriptorSetBase64 = grpc.descriptorSetBase64 ?? grpc.protoInfo?.descriptorSetBase64 ?? null;
        const bundleKey = getProtoBundleKey(request, grpc, descriptorSetBase64);
        const existingBundle = protoBundleMap.get(bundleKey);
        if (existingBundle) {
          if (!existingBundle.requestIds.includes(request.id)) existingBundle.requestIds.push(request.id);
          if (descriptorSetBase64) existingBundle.descriptorSetBase64 = descriptorSetBase64;
          if (grpc.protoInfo) existingBundle.protoInfo = { ...grpc.protoInfo, descriptorSetBase64: undefined };
          if (grpc.protoSource) existingBundle.protoSource = grpc.protoSource;
          if (grpc.protoName) existingBundle.protoName = grpc.protoName;
          if (grpc.includeDir) existingBundle.includeDir = grpc.includeDir;
        } else {
          protoBundleMap.set(bundleKey, {
            id: bundleKey,
            requestIds: [request.id],
            protoName: grpc.protoName ?? "",
            protoSource: grpc.protoSource ?? "",
            includeDir: grpc.includeDir ?? "",
            protoInfo: grpc.protoInfo
              ? { ...grpc.protoInfo, descriptorSetBase64: undefined }
              : null,
            descriptorSetBase64
          });
        }
      }
      const stripDescriptorFromRequest = (request: ApiRequest): ApiRequest => {
        const config = request.protocolConfig ? { ...request.protocolConfig } : undefined;
        const grpc = (config as any)?.grpc;
        if (!grpc) return request;
        (config as any).grpc = {
          ...grpc,
          protoBundleId: getProtoBundleKey(request, grpc, grpc.descriptorSetBase64 ?? grpc.protoInfo?.descriptorSetBase64 ?? null),
          descriptorSetBase64: undefined,
          protoInfo: grpc.protoInfo
            ? { ...grpc.protoInfo, descriptorSetBase64: undefined }
            : grpc.protoInfo
        };
        return { ...request, protocolConfig: config };
      };
      data = {
        format: "wirebench-collection", version: 1, workspace: workspaceName,
        folders,
        requests: requests.map(stripDescriptorFromRequest),
        tabs: openTabs.map(stripDescriptorFromRequest),
        activeTabId,
        environments: envProfiles, activeEnvironmentId: activeEnvId,
        protoBundles: Array.from(protoBundleMap.values())
      };
      filename = "wirebench.native.json";
    }
    try {
      const path = await saveFileDialog({ title: lang === "fa" ? "ذخیره فایل خروجی" : "Save export file", defaultPath: filename, filters: [{ name: "JSON", extensions: ["json"] }] });
      if (!path) return;
      await invoke("write_export_file", { path, contents: JSON.stringify(data, null, 2) });
      setShowExport(false);
      setToast(lang === "fa" ? "فایل در مسیر انتخاب‌شده ذخیره شد." : "Export saved to the selected location.");
    } catch (e) { setError(String(e)); }
  };

  const loadProto = async (file?: File) => {
    if (!file) return;
    setLoading(true); setError("");
    try {
      const source = await file.text();
      const info = await invoke<ProtoInfo>("inspect_proto", { protoSource: source, includeDir: includeDir || null });
      setProtoSource(source); setProtoName(file.name); setProtoInfo(info); setReflectionMode(false);
      const first = info.services[0];
      const firstMethod = first?.methods[0];
      setSelectedService(first?.name ?? "");
      setSelectedMethod(firstMethod?.name ?? "");
      setGrpcFieldDrafts({});
      setGrpcBodyMode("form");
      setTab("Body");
      setProtocol("gRPC");
      const existingGrpcConfig = (active.protocolConfig as any)?.grpc ?? {};
      const requestBodies = { ...(existingGrpcConfig.requestBodies ?? {}) };
      const firstMethodKey = first && firstMethod ? `${first.name}/${firstMethod.name}` : "";
      const firstBody = firstMethodKey && requestBodies[firstMethodKey]
        ? requestBodies[firstMethodKey]
        : firstMethod?.clientStreaming ? "[{}]" : "{}";
      update({
        protocol: "gRPC",
        name: file.name.replace(/\.proto$/i, ""),
        body: firstBody,
        protocolConfig: { ...(active.protocolConfig ?? {}), grpc: {
          ...existingGrpcConfig,
          protoBundleId: uid(),
          protoSource: source, protoName: file.name, protoInfo: info,
          selectedService: first?.name ?? "", selectedMethod: firstMethod?.name ?? "", requestBodies
        } }
      });
      setShowProto(false); setToast(`${t("Loaded services")}: ${info.services.length}`);
    } catch (e) { setError(String(e)); }
    finally { setLoading(false); }
  };

  const filtered = requests.filter(r => `${r.name} ${r.url}`.toLowerCase().includes(search.toLowerCase()));
  const renderRequestRow = (request: ApiRequest) => (
    <div key={request.id} className="request-row-wrap" draggable onDragStart={e => { setDraggingRequestId(request.id); e.dataTransfer.setData("text/wirebench-request", request.id); e.dataTransfer.effectAllowed = "move"; }} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const source = e.dataTransfer.getData("text/wirebench-request") || draggingRequestId; if (source) reorderRequests(source, request.id); setDraggingRequestId(null); }}>
      <button className={`request-row ${request.id === active.id ? "selected" : ""}`} onClick={() => openRequest(request)}>
        <GripVertical size={12} className="drag-grip"/>
        <span className={`method-tag ${request.protocol === "gRPC" ? "grpc" : request.method.toLowerCase()}`}>{request.protocol === "gRPC" ? "RPC" : request.protocol === "MQTT" ? "MQTT" : request.protocol === "WebSocket" ? "WS" : request.protocol === "SSE" ? "SSE" : request.protocol === "TCP" || request.protocol === "UDP" ? request.protocol : request.method}</span>
        <span className="request-label">{request.name}</span>
      </button>
      <button className="request-row-menu" title={lang === "fa" ? "عملیات درخواست" : "Request actions"} onClick={() => setRequestMenuId(prev => prev === request.id ? null : request.id)}><MoreHorizontal size={14}/></button>
      {requestMenuId === request.id && <div className="request-context-menu">
        <button onClick={() => renameRequest(request)}><Pencil size={13}/>{lang === "fa" ? "تغییر نام" : "Rename"}</button>
        <button onClick={() => duplicateRequest(request)}><Copy size={13}/>{lang === "fa" ? "تکثیر درخواست" : "Duplicate"}</button>
        <label>{lang === "fa" ? "انتقال به پوشه" : "Move to folder"}<select value={request.folderId ?? ""} onChange={e => moveRequestToFolder(request.id, e.target.value)}><option value="">{lang === "fa" ? "ریشه مجموعه" : "Collection root"}</option>{folders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}</select></label>
        <button className="danger-action" onClick={() => deleteRequest(request)}><Trash2 size={13}/>{lang === "fa" ? "حذف" : "Delete"}</button>
      </div>}
    </div>
  );
  const activeService: ProtoService | undefined = protoInfo?.services.find(s => s.name === selectedService);
  const liveProtocols = ["MQTT", "SSE", "TCP", "UDP", "WebSocket"].includes(protocol) || (protocol === "GraphQL" && graphqlSubActive);
  const responseBody = liveProtocols ? JSON.stringify(protocolEvents.map(e => ({ time: new Date(e.timestamp).toLocaleTimeString(), protocol: e.protocol, event: e.kind, ...e.data })), null, 2) : grpcResult ? JSON.stringify(grpcResult.body, null, 2) : result?.body ?? "";
  const liveConnected = !!protocolSessionId && protocolEvents[protocolEvents.length - 1]?.kind !== "disconnected" && protocolEvents[protocolEvents.length - 1]?.kind !== "closed";
  const status = liveProtocols ? (liveConnected ? 101 : undefined) : grpcResult ? 200 : result?.status;
  const elapsed = grpcResult?.elapsedMs ?? result?.elapsedMs;
  const size = result?.sizeBytes ?? new Blob([responseBody]).size;
  const timingTrace = result?.timing ? {
    totalMs: result.timing.totalMs,
    dnsPerformed: result.timing.dnsPerformed,
    resolvedAddresses: result.timing.resolvedAddresses,
    note: result.timing.connectionPhaseNote,
    endpoint: result.finalUrl,
    sizeBytes: result.sizeBytes,
    phases: [
      { name: "DNS Lookup", label: lang === "fa" ? "تبدیل دامنه به IP" : "Hostname resolution", value: result.timing.dnsLookupMs },
      { name: "Request → Headers", label: lang === "fa" ? "اتصال + TLS + ارسال + انتظار تا اولین بایت" : "Connection + TLS + upload + time to first byte", value: result.timing.requestToHeadersMs },
      { name: "Content Download", label: lang === "fa" ? "دریافت بدنه پاسخ" : "Response body download", value: result.timing.downloadMs }
    ]
  } : grpcResult?.timing ? {
    totalMs: grpcResult.timing.totalMs,
    dnsPerformed: grpcResult.timing.dnsPerformed,
    resolvedAddresses: grpcResult.timing.resolvedAddresses,
    note: grpcResult.timing.note,
    endpoint: active.url,
    sizeBytes: new Blob([responseBody]).size,
    phases: [
      { name: "DNS Lookup", label: lang === "fa" ? "تبدیل دامنه به IP (پیش‌بررسی)" : "DNS preflight lookup", value: grpcResult.timing.dnsLookupMs },
      { name: "Channel Connect", label: lang === "fa" ? "اتصال TCP و مذاکره TLS" : "TCP connection and TLS negotiation", value: grpcResult.timing.connectMs },
      { name: "RPC Round Trip", label: lang === "fa" ? "ارسال، پردازش سرور و دریافت پاسخ" : "Request, server processing and response/stream", value: grpcResult.timing.rpcMs }
    ]
  } : null;

  return (
    <div className="app-shell" dir={lang === "fa" ? "rtl" : "ltr"} data-theme={resolvedTheme} data-density={density} data-reduce-motion={reduceMotion ? "true" : "false"} style={{ "--app-zoom": zoom / 100, "--wb-accent": accent === "blue" ? "#60a5fa" : accent === "violet" ? "#a78bfa" : accent === "orange" ? "#fb923c" : "#b8f36b", width: `${10000 / zoom}vw`, height: `${10000 / zoom}vh` } as CSSProperties}>
      <header className="topbar">
        <div className="brand" title="One Workbench. Every Protocol." aria-label="Wirebench — One Workbench. Every Protocol."><div className="brand-mark"><img src="/wirebench-mark.svg" alt=""/></div><span>Wire<span className="brand-accent">bench</span></span><span className="version">1.1.4</span></div>
        <div className="topbar-center"><button className="workspace-pill" onClick={() => setShowWorkspace(true)} title={lang === "fa" ? "مدیریت فضای کاری" : "Manage workspaces"}><Layers3 size={14}/> {workspaceName} <ChevronDown size={13}/></button><div className="topbar-divider"/><span className="project-name">API Playground</span></div>
        <div className="top-actions">
          <button className="icon-btn" title={t("Import")} onClick={() => setShowImport(true)}><Import size={16}/></button>
          <button className="icon-btn" title={lang === "fa" ? "خروجی گرفتن" : "Export collection"} onClick={exportAll}><ArrowDownToLine size={16}/></button>
          <div className="topbar-divider"/>
          <button className="icon-btn" title={t("Settings")} onClick={() => setSidebar("Settings")}><Settings2 size={16}/></button>
          <div className="avatar">WB</div>
        </div>
      </header>

      <div className="main-layout">
        <aside className="rail">
          <button className={sidebar === "Collections" ? "rail-btn active" : "rail-btn"} onClick={() => setSidebar("Collections")} title={t("Collections")}><Folder size={18}/></button>
          <button className={sidebar === "History" ? "rail-btn active" : "rail-btn"} onClick={() => setSidebar("History")} title={t("History")}><History size={18}/></button>
          <button className={sidebar === "Proto files" ? "rail-btn active" : "rail-btn"} onClick={() => setSidebar("Proto files")} title={t("Proto files")}><FileCode2 size={18}/></button>
          <button className={sidebar === "Load test" ? "rail-btn active" : "rail-btn"} onClick={() => setSidebar("Load test")} title={t("Load test")}><Activity size={18}/></button>
          <button className={sidebar === "Environments" ? "rail-btn active" : "rail-btn"} onClick={() => setSidebar("Environments")} title={lang === "fa" ? "محیط‌ها" : "Environments"}><Braces size={18}/></button>
          <div className="rail-spacer"/>
          <button className="rail-btn" onClick={() => setShowImport(true)} title="Import collection"><Upload size={18}/></button>
          <button className="rail-btn" onClick={() => setSidebar("Settings")} title={t("Settings")}><Settings2 size={18}/></button>
        </aside>

        <aside className="sidebar">
          <div className="sidebar-heading"><span>{t(sidebar)}</span><button className="icon-btn small" onClick={sidebar === "Environments" ? addEnvironment : newRequest} title={sidebar === "Environments" ? "New environment" : "New request"}><Plus size={15}/></button></div>
          {sidebar !== "Settings" && sidebar !== "Environments" && sidebar !== "Load test" && sidebar !== "Proto files" && <div className="searchbox"><Search size={14}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder={t("Search requests")}/></div>}
          {sidebar === "Collections" && <>
            <div className="collection-title" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const source=e.dataTransfer.getData("text/wirebench-request") || draggingRequestId;if(source)moveRequestToFolder(source,"");setDraggingRequestId(null);}}><FolderOpen size={14}/> <span>{t("API Playground")}</span><button className="collection-tool" title={lang === "fa" ? "ساخت پوشه" : "New folder"} onClick={createFolder}><FolderPlus size={14}/></button></div>
            <div className="request-list">
              {filtered.filter(request => !request.folderId || !folders.some(folder => folder.id === request.folderId)).map(renderRequestRow)}
              {folders.map(folder => {
                const items = filtered.filter(request => request.folderId === folder.id);
                return <div key={folder.id} className="folder-group" onDragOver={e => e.preventDefault()} onDrop={e => {e.preventDefault();const source=e.dataTransfer.getData("text/wirebench-request") || draggingRequestId;if(source)moveRequestToFolder(source,folder.id);setDraggingRequestId(null);}}>
                  <div className="folder-heading"><Folder size={13}/><span>{folder.name}</span><button title={lang === "fa" ? "تغییر نام پوشه" : "Rename folder"} onClick={() => renameFolder(folder)}><Pencil size={11}/></button><button title={lang === "fa" ? "حذف پوشه" : "Delete folder"} onClick={() => deleteFolder(folder)}><Trash2 size={11}/></button></div>
                  {items.map(renderRequestRow)}
                </div>;
              })}
              {!filtered.length && <div className="empty-small">{t("No saved requests yet")}</div>}
            </div>
            <button className="sidebar-add" onClick={newRequest}><Plus size={14}/> {t("New request")}</button>
            <div className="sidebar-footer"><div className="status-dot"/> {t("Local workspace")} <span>•</span> {t("Saved locally")}</div>
          </>}
          {sidebar === "History" && <div className="request-list history-list">{history.filter(h=>`${h.name} ${h.url}`.toLowerCase().includes(search.toLowerCase())).map(item=><button key={item.id} className="request-row" onClick={()=>openRequest(item.request)}><span className={`method-tag ${item.protocol === "gRPC" ? "grpc" : item.method.toLowerCase()}`}>{item.protocol === "gRPC" ? "RPC" : item.method}</span><span className="request-label">{item.name}</span><span className="history-status">{item.status ?? "—"}</span></button>)}{history.length===0 && <div className="empty-panel"><Clock3 size={20}/><span>{t("Recent requests will appear here.")}</span></div>}<button className="sidebar-add" onClick={()=>setHistory([])} disabled={!history.length}><Trash2 size={13}/> {t("Clear history")}</button></div>}
          {sidebar === "Proto files" && <div className="proto-sidebar">
            <button className="primary-outline full" onClick={() => protoRef.current?.click()}><FileCode2 size={15}/> {t("Import .proto")}</button>
            {protoName && <div className="proto-loaded"><Check size={14}/><span>{protoName}</span></div>}
            {protoInfo?.services.map(s => <div key={s.name} className="proto-service"><div>{s.name}</div>{s.methods.map(m => <button key={m.name} onClick={() => {selectGrpcMethod(s.name,m.name);setProtocol("gRPC");update({protocol:"gRPC",url:active.url || "localhost:50051"});}}>{m.name}</button>)}</div>)}
          </div>}
          {sidebar === "Load test" && <div className="settings-list">
            <div className="settings-note">{t("Load testing sends real traffic to the selected endpoint. Use only systems you own or are authorized to test.")}</div>
            <label>{t("Target URL")}<input dir="ltr" value={loadTestUrl} onChange={e=>setLoadTestUrl(e.target.value)} placeholder={active.url}/></label>
            <label>{t("Concurrency")}<input type="number" min="1" max="100" value={loadTestConcurrency} onChange={e=>setLoadTestConcurrency(Math.min(100,Math.max(1,Number(e.target.value))))}/></label>
            <label>{t("Duration (ms)")}<input type="number" min="1000" max="120000" step="1000" value={loadTestDuration} onChange={e=>setLoadTestDuration(Math.min(120000,Math.max(1000,Number(e.target.value))))}/></label>
            <button className="send-btn full-send" disabled={loading} onClick={runLoadTest}><Play size={13}/> {loading ? t("Running...") : t("Run load test")}</button>
            {loadTestResult && <div className="loadtest-result">
              <b>{loadTestResult.totalRequests} requests</b>
              <span>RPS: {Number(loadTestResult.requestsPerSecond).toFixed(1)}</span>
              <span>Success: {loadTestResult.successfulRequests} · Failed: {loadTestResult.failedRequests}</span>
              <span>Avg: {loadTestResult.averageLatencyMs.toFixed(1)} ms</span>
              <span>p50 {loadTestResult.p50LatencyMs} · p95 {loadTestResult.p95LatencyMs} · p99 {loadTestResult.p99LatencyMs} ms</span>
            </div>}
          </div>}
          {sidebar === "Environments" && <div className="environment-manager">
            <div className="environment-toolbar">
              <select value={activeEnvId} onChange={e=>setActiveEnvId(e.target.value)}>{envProfiles.map(env=><option key={env.id} value={env.id}>{env.name}</option>)}</select>
              <button className="secondary-btn" onClick={addEnvironment}><Plus size={13}/>{lang === "fa" ? "جدید" : "New"}</button>
              <button className="icon-btn tiny" onClick={renameEnvironment} title={lang === "fa" ? "تغییر نام" : "Rename"}><Pencil size={13}/></button>
              <button className="icon-btn tiny danger-action" onClick={()=>{if(envProfiles.length>1){const next=envProfiles.filter(e=>e.id!==activeEnvId);setEnvProfiles(next);setActiveEnvId(next[0].id);}}} disabled={envProfiles.length<=1} title={lang === "fa" ? "حذف محیط" : "Delete environment"}><Trash2 size={13}/></button>
            </div>
            <div className="environment-modebar"><span>{lang === "fa" ? "متغیرهای محیطی" : "Environment variables"}<small>{Object.keys(readEnvironmentObject()).length} vars</small></span><div><button className={envEditorMode === "form" ? "active" : ""} onClick={()=>setEnvEditorMode("form")}>{lang === "fa" ? "فیلدها" : "Fields"}</button><button className={envEditorMode === "json" ? "active" : ""} onClick={()=>setEnvEditorMode("json")}>JSON</button></div></div>
            {envEditorMode === "json" ? <textarea className="environment-json env-json-full" spellCheck={false} value={envVariables} onChange={e=>setEnvVariables(e.target.value)} placeholder={'{\n  "baseUrl": "https://api.example.com",\n  "token": "{{secret:api.token}}"\n}'}/> : <>
              <div className="env-search"><Search size={13}/><input value={envSearch} onChange={e=>setEnvSearch(e.target.value)} placeholder={lang === "fa" ? "جست‌وجوی متغیرها" : "Filter variables"}/></div>
              <div className="env-fields-list">
                {Object.entries(readEnvironmentObject()).filter(([key])=>key.toLowerCase().includes(envSearch.toLowerCase())).map(([key,value], envIndex)=>{
                  const valueType = typeof value === "boolean" ? "boolean" : typeof value === "number" ? "number" : value !== null && typeof value === "object" ? "json" : "string";
                  const valueText = valueType === "json" ? JSON.stringify(value,null,2) : String(value ?? "");
                  return <div className="env-field-row" key={`env-row-${envIndex}`}>
                    <input className="env-field-key" value={key} aria-label="Variable name" onChange={e=>updateEnvironmentField(key,e.target.value,valueText,valueType)} />
                    {valueType === "boolean" ? <select className="env-field-value" value={valueText} onChange={e=>updateEnvironmentField(key,key,e.target.value,"boolean")}><option value="true">true</option><option value="false">false</option></select> : <input className="env-field-value" value={valueText} aria-label="Variable value" onChange={e=>updateEnvironmentField(key,key,e.target.value,valueType)} />}
                    <select className="env-field-type" value={valueType} aria-label="Variable type" onChange={e=>updateEnvironmentField(key,key,valueText,e.target.value)}><option value="string">str</option><option value="number">num</option><option value="boolean">bool</option><option value="json">json</option></select>
                    <button className="icon-btn tiny" onClick={()=>removeEnvironmentField(key)} title={lang === "fa" ? "حذف متغیر" : "Remove variable"}><X size={12}/></button>
                  </div>;
                })}
                {Object.keys(readEnvironmentObject()).length===0 && <div className="empty-panel"><Braces size={20}/><span>{lang === "fa" ? "متغیری تعریف نشده است." : "No variables defined yet."}</span></div>}
              </div>
              <button className="add-row env-add-field" onClick={addEnvironmentField}><Plus size={13}/>{lang === "fa" ? "افزودن متغیر" : "Add variable"}</button>
            </>}
            <div className="environment-hint">{lang === "fa" ? "از {{variableName}} در URL، هدرها، بدنه و تنظیمات پروتکل استفاده کن. مقادیر حساس را در خزانه سیستم‌عامل نگه دار." : "Use {{variableName}} in URLs, headers, bodies and protocol settings. Store sensitive values in the OS credential vault."}</div>
          </div>}
          {sidebar === "Settings" && <div className="settings-list">
            <div className="settings-section-title">{t("Language and appearance")}</div>
            <label>{t("Language")}
              <select value={lang} onChange={e => setLang(e.target.value as Language)}>
                <option value="en">English</option><option value="fa">فارسی</option>
              </select>
            </label>
            <div className="settings-preference-grid">
              <label>{t("Theme")}<select value={theme} onChange={e => setTheme(e.target.value as Theme)}><option value="system">{lang === "fa" ? "مطابق سیستم" : "System"}</option><option value="dark">{lang === "fa" ? "تیره" : "Dark"}</option><option value="light">{lang === "fa" ? "روشن" : "Light"}</option><option value="midnight">Midnight</option><option value="nord">Nord</option></select></label>
              <label>{lang === "fa" ? "تراکم رابط" : "Interface density"}<select value={density} onChange={e=>setDensity(e.target.value as Density)}><option value="comfortable">{lang === "fa" ? "راحت" : "Comfortable"}</option><option value="compact">{lang === "fa" ? "فشرده" : "Compact"}</option></select></label>
              <label>{lang === "fa" ? "رنگ تأکیدی" : "Accent color"}<select value={accent} onChange={e=>setAccent(e.target.value as Accent)}><option value="lime">Lime</option><option value="blue">Blue</option><option value="violet">Violet</option><option value="orange">Orange</option></select></label>
            </div>
            <label>{t("Interface scale")} <strong className="scale-value">{zoom}%</strong><input className="zoom-slider" type="range" min="80" max="125" step="5" value={zoom} onChange={e => setZoom(Number(e.target.value))}/></label>
            <label className="toggle-row"><input type="checkbox" checked={reduceMotion} onChange={e=>setReduceMotion(e.target.checked)}/> {lang === "fa" ? "کاهش انیمیشن‌ها" : "Reduce motion"}</label>
            <button className="secondary-btn settings-reset" onClick={() => {setLang("en");setTheme("dark");setZoom(100);setDensity("comfortable");setAccent("lime");setReduceMotion(false);}}><Settings2 size={13}/> {t("Reset appearance")}</button>
            <div className="settings-note">{lang === "fa" ? "مدیریت محیط‌ها از بخش مستقل Environments در نوار کناری انجام می‌شود." : "Manage profiles and variables in the dedicated Environments section in the sidebar."}</div>
            <div className="settings-section-title">{t("Secret Vault (OS Credential Store)")}</div>
            <label>{t("Secret key")}<input value={vaultKey} onChange={e=>setVaultKey(e.target.value)} placeholder="api.production.token"/></label>
            <label>{t("Secret value")}<input type="password" value={vaultValue} onChange={e=>setVaultValue(e.target.value)} placeholder="Stored in Windows Credential Manager"/></label>
            <div className="protocol-compose"><button className="secondary-btn" onClick={saveVaultSecret} disabled={!vaultKey.trim() || !vaultValue}><ShieldCheck size={13}/> {t("Save secret")}</button><button className="secondary-btn" onClick={loadVaultSecret} disabled={!vaultKey.trim()}>{t("Load")}</button><button className="secondary-btn" onClick={deleteVaultSecret} disabled={!vaultKey.trim()}>{t("Delete")}</button></div>
            <div className="settings-note">Use {"{{secret:api.production.token}}"} in URLs, headers and bodies. Secret values are resolved by the native engine and are not written into the collection.</div>
            <div className="settings-section-title">{t("TLS / mTLS Certificates")}</div>
            <label>{t("Root CA PEM")}<textarea className="environment-json" value={rootCaPem} onChange={e=>setRootCaPem(e.target.value)} placeholder="-----BEGIN CERTIFICATE-----"/></label>
            <label>{t("Client certificate PEM")}<textarea className="environment-json" value={clientCertPem} onChange={e=>setClientCertPem(e.target.value)} placeholder="-----BEGIN CERTIFICATE-----"/></label>
            <label>{t("Client private key PEM")}<textarea className="environment-json" value={clientKeyPem} onChange={e=>setClientKeyPem(e.target.value)} placeholder="-----BEGIN PRIVATE KEY-----"/></label>
            <div className="settings-note">Keep private keys out of exported collections and source control. For sensitive long-term storage, use the OS credential store.</div>
            <div className="settings-section-title">{t("Connection settings")}</div>
            <label>{t("Request timeout")} <input type="number" value={timeout} onChange={e => setTimeoutValue(Number(e.target.value))}/> <small>{t("milliseconds")}</small></label>
            <label className="toggle-row"><input type="checkbox" checked={insecureTls} onChange={e => setInsecureTls(e.target.checked)}/> {t("Disable TLS verification (HTTP)")}</label>
            <div className="settings-note">{t("Changes are applied to new requests. Keep certificate verification enabled unless you are testing a trusted development endpoint.")}</div>
          </div>}
        </aside>

        <main className="content">
          <div className="tabsbar">
            <div className={`open-tabs-strip ${draggingTabId ? "tab-drag-active" : ""}`} role="group" aria-label={lang === "fa" ? "تب‌های باز" : "Open requests"} onPointerMove={handleTabStripPointerMove}>
              {openTabs.map(request => <div
                key={request.id}
                data-wirebench-tab-id={request.id}
                ref={getTabElementRef(request.id)}
                className={`request-tab ${request.id === activeTabId ? "active" : ""} ${draggingTabId === request.id ? "is-dragging" : ""} ${dragOverTabId === request.id ? "is-drop-target" : ""}`}
                onClick={event => {
                  if (suppressTabClickRef.current) {
                    suppressTabClickRef.current = false;
                    event.preventDefault();
                    return;
                  }
                  activateTab(request.id);
                }}
                title={request.name}
              >
                <button
                  type="button"
                  className="tab-drag-handle"
                  aria-label={lang === "fa" ? `جابجایی تب ${request.name}` : `Move tab ${request.name}`}
                  title={lang === "fa" ? "برای جابجایی بکشید" : "Drag to reorder"}
                  onPointerDown={event => beginTabDrag(event, request.id)}
                  onClick={event => event.stopPropagation()}
                  onKeyDown={event => {
                    if (event.altKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
                      event.preventDefault();
                      const index = openTabs.findIndex(item => item.id === request.id);
                      const towardVisualEnd = lang === "fa" ? event.key === "ArrowLeft" : event.key === "ArrowRight";
                      const delta = towardVisualEnd ? 1 : -1;
                      const target = openTabs[Math.max(0, Math.min(openTabs.length - 1, index + delta))];
                      if (target) reorderTabs(request.id, target.id, delta > 0 ? "after" : "before");
                    }
                  }}
                ><GripVertical size={13}/></button>
                <Globe2 size={13}/>
                <span>{request.name || "Untitled request"}</span>
                {!requests.some(saved => saved.id === request.id) && <i className="unsaved-dot" title={lang === "fa" ? "ذخیره نشده" : "Unsaved"}/>}
                <button className="tab-duplicate" onClick={event => {event.stopPropagation();duplicateTab(request.id);}} title={lang === "fa" ? "تکثیر تب" : "Duplicate tab"}><Copy size={11}/></button>
                <button className="tab-close" onClick={event => {event.stopPropagation();closeTab(request.id);}} title={lang === "fa" ? "بستن تب" : "Close tab"}><X size={12}/></button>
              </div>)}
            </div>
            <button className="tab-add" onClick={newRequest} title={t("New request")}><Plus size={15}/></button>
            <div className="tabs-spacer"/>
            <span className="environment-label">{t("Environment")}</span>
            <select className="environment-select" value={activeEnvId} onChange={e=>setActiveEnvId(e.target.value)}>
              {envProfiles.map(env=><option key={env.id} value={env.id}>{env.name}</option>)}
            </select>
            <button className="icon-btn tiny" title="Add environment" onClick={addEnvironment}><Plus size={14}/></button>
          </div>

          <section className="request-area">
            <div className="request-title-row">
              <input className="request-name" value={active.name} onChange={e => update({name:e.target.value})} aria-label="Request name"/>
              <div className="request-actions"><button className="text-btn" onClick={saveActive}><Save size={14}/> {t("Save")}</button><button className="icon-btn small" title={lang === "fa" ? "عملیات درخواست" : "Request actions"} onClick={() => setRequestMenuId(prev => prev === active.id ? null : active.id)}><MoreHorizontal size={16}/></button></div>
              {requestMenuId === active.id && <div className="request-context-menu request-title-menu">
                <button onClick={() => renameRequest(active)}><Pencil size={13}/>{lang === "fa" ? "تغییر نام" : "Rename"}</button>
                <button onClick={() => duplicateRequest(active)}><Copy size={13}/>{lang === "fa" ? "تکثیر درخواست" : "Duplicate"}</button>
                <label>{lang === "fa" ? "انتقال به پوشه" : "Move to folder"}<select value={active.folderId ?? ""} onChange={e => moveRequestToFolder(active.id, e.target.value)}><option value="">{lang === "fa" ? "ریشه مجموعه" : "Collection root"}</option>{folders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}</select></label>
                <button className="danger-action" onClick={() => deleteRequest(active)}><Trash2 size={13}/>{lang === "fa" ? "حذف درخواست" : "Delete request"}</button>
              </div>}
            </div>
            <div className="protocol-switch">
              {(["REST","gRPC","GraphQL","SOAP","WebSocket","MQTT","SSE","TCP","UDP"] as Protocol[]).map(p => <button key={p} className={protocol === p ? "protocol-chip active" : "protocol-chip"} onClick={() => { if (protocolSessionId) void stopProtocol(); setWsConnected(false); setWsStatus("Disconnected"); setProtocol(p); update({protocol:p}); setProtocolEvents([]); }}>{t(p)}</button>)}
            </div>
            <div className="connection-checkbar"><button className="connection-test-btn" onClick={runConnectionTest} disabled={connectionTesting || !active.url.trim()} title={lang === "fa" ? "بررسی DNS، اتصال و Handshake پروتکل" : "Check DNS, socket connectivity and protocol handshake"}><Wifi size={13}/>{connectionTesting ? (lang === "fa" ? "در حال بررسی..." : "Testing...") : (lang === "fa" ? "تست اتصال" : "Test connection")}</button>{connectionTest && <span className={`connection-test-status ${connectionTest.status}`} title={connectionTest.message}>{connectionTest.status === "connected" ? "● " : connectionTest.status === "unverified" ? "◌ " : "● "}{connectionTest.host ? `${connectionTest.host}:${connectionTest.port} · ` : ""}{connectionTest.message} <small>DNS {connectionTest.dnsMs.toFixed(1)} ms · Connect {connectionTest.connectMs.toFixed(1)} ms · Handshake {connectionTest.handshakeMs.toFixed(1)} ms</small></span>}</div>

            {protocol === "gRPC" ? <>
              <div className="grpc-toolbar">
                <div className="grpc-pill"><Radio size={14}/> gRPC</div>
                <input dir="ltr" className="url-input" value={active.url} onChange={e => update({url:e.target.value})} placeholder="localhost:50051"/>
                <label className="tls-toggle"><input type="checkbox" checked={grpcTls} onChange={e => setGrpcTls(e.target.checked)}/> TLS</label>
                <button className="send-btn" onClick={handleSend} disabled={loading}><Play size={14} fill="currentColor"/>{loading ? t("Calling...") : t("Invoke")}</button>
              </div>
              <div className="grpc-selectors">
                <select value={selectedService} onChange={e => {
                  const serviceName = e.target.value;
                  const firstMethod = protoInfo?.services.find(service => service.name === serviceName)?.methods[0];
                  selectGrpcMethod(serviceName, firstMethod?.name ?? "");
                }}>
                  <option value="">{t("Select service")}</option>{protoInfo?.services.map(s=><option key={s.name} value={s.name}>{s.name}</option>)}
                </select>
                <select value={selectedMethod} onChange={e => selectGrpcMethod(selectedService,e.target.value)}>
                  <option value="">{t("Select method")}</option>{activeService?.methods.map(m=><option key={m.name} value={m.name}>{m.name}{m.clientStreaming && " · client stream"}{m.serverStreaming && " · server stream"}</option>)}
                </select>
                <button className="secondary-btn" onClick={() => setShowProto(true)}><FileCode2 size={14}/> {t("Load Proto")}</button>
                <button className="secondary-btn" onClick={loadReflection} disabled={loading}><Radio size={14}/> {t("Server Reflection")}</button>
              </div>
              {reflectionMode && <div className="method-info"><span className="status-ok">{t("Discovered through server reflection")}</span></div>}
              {currentMethod && <div className="method-info"><span>{t("Request:")} <b>{currentMethod.inputType}</b></span><span>{t("Response:")} <b>{currentMethod.outputType}</b></span><span>{currentMethod.clientStreaming ? t("Client streaming") : t("Unary input")} · {currentMethod.serverStreaming ? t("Server streaming") : t("Single response")}</span></div>}
            </> : protocol === "WebSocket" ? <>
              <div className="url-row">
                <div className="grpc-pill">WS</div>
                <input dir="ltr" className="url-input" value={active.url} onChange={e => update({url:e.target.value})} placeholder="wss://echo.websocket.events"/>
                <button className="send-btn" onClick={handleSend}><Play size={14} fill="currentColor"/>{protocolSessionId ? t("Disconnect") : t("Connect")}</button>
              </div>
              <div className="ws-compose"><input value={wsMessage} onChange={e=>setWsMessage(e.target.value)} placeholder="Message payload"/><select value={wsEncoding} onChange={e=>setWsEncoding(e.target.value as "text" | "hex")}><option value="text">{t("Text")}</option><option value="hex">{t("Hex")}</option></select><button className="secondary-btn" onClick={sendWsMessage} disabled={!wsConnected}>{t("Send message")}</button><span className={wsConnected ? "ws-online" : "ws-offline"}>{wsStatus}</span></div>
            </> : protocol === "GraphQL" ? <>
              <div className="url-row"><div className="grpc-pill">GraphQL</div><input dir="ltr" className="url-input" value={active.url} onChange={e=>update({url:e.target.value})} placeholder="https://api.example.com/graphql"/><button className="send-btn" onClick={runHttp} disabled={loading}><Play size={14} fill="currentColor"/> Send</button></div>
              <div className="protocol-compose"><button className="secondary-btn" onClick={startGraphqlSubscription} disabled={!!protocolSessionId}><Radio size={14}/> {t("Start GraphQL Subscription")}</button><span className={graphqlSubActive ? "ws-online" : "protocol-hint"}>{graphqlSubActive ? "Subscription active" : "graphql-transport-ws"}</span><button className="secondary-btn" onClick={stopProtocol} disabled={!protocolSessionId}>Stop</button></div>
            </> : protocol === "MQTT" ? <>
              <div className="url-row"><div className="grpc-pill">MQTT</div><input dir="ltr" className="url-input" value={active.url} onChange={e=>update({url:e.target.value})} placeholder="mqtt://localhost:1883"/><button className="send-btn" onClick={handleSend}><Play size={14} fill="currentColor"/>{protocolSessionId ? t("Disconnect") : t("Connect")}</button></div>
              <div className="protocol-form-grid">
                <label>{t("MQTT version")}<select value={mqttVersion} onChange={e=>setMqttVersion(e.target.value as "3.1.1" | "5.0")}><option value="3.1.1">3.1.1</option><option value="5.0">5.0</option></select></label>
                <label>{t("Transport")}<select value={mqttTransport} onChange={e=>setMqttTransport(e.target.value as any)}><option value="tcp">TCP</option><option value="tls">TLS</option><option value="ws">WebSocket</option><option value="wss">Secure WebSocket</option></select></label>
                <label>{t("Client ID")}<input value={mqttClientId} onChange={e=>setMqttClientId(e.target.value)} placeholder="wirebench-client"/></label>
                <label>{t("Username")}<input value={mqttUsername} onChange={e=>setMqttUsername(e.target.value)} placeholder="optional"/></label>
                <label>{t("Password")}<input type="password" value={mqttPassword} onChange={e=>setMqttPassword(e.target.value)} placeholder="optional"/></label>
                <label>{t("Keep alive")}<input type="number" min="5" max="600" value={mqttKeepAlive} onChange={e=>setMqttKeepAlive(Number(e.target.value))}/></label>
              </div>
              <div className="protocol-compose"><input dir="ltr" value={mqttTopic} onChange={e=>setMqttTopic(e.target.value)} placeholder="subscribe/topic or + wildcard"/><select value={mqttQos} onChange={e=>setMqttQos(Number(e.target.value))}><option value={0}>QoS 0</option><option value={1}>QoS 1</option><option value={2}>QoS 2</option></select><label className="check-inline"><input type="checkbox" checked={mqttRetain} onChange={e=>setMqttRetain(e.target.checked)}/>{t("Retain")}</label><button className="secondary-btn" onClick={subscribeMqtt} disabled={!protocolSessionId}>{t("Subscribe")}</button></div>
              <div className="protocol-compose"><input dir="ltr" value={mqttPublishTopic} onChange={e=>setMqttPublishTopic(e.target.value)} placeholder="publish/topic"/><input value={mqttPayload} onChange={e=>setMqttPayload(e.target.value)} placeholder={t("Payload")}/><select value={mqttEncoding} onChange={e=>setMqttEncoding(e.target.value as "text" | "hex")}><option value="text">{t("Text")}</option><option value="hex">{t("Hex")}</option></select><button className="secondary-btn" onClick={publishMqtt} disabled={!protocolSessionId}>{t("Publish")}</button></div>
              {mqttVersion === "5.0" && <div className="protocol-compose mqtt5-properties">
                <input value={mqttContentType} onChange={e=>setMqttContentType(e.target.value)} placeholder="Content-Type (e.g. application/json)"/>
                <input type="number" min="0" max="86400" value={mqttMessageExpiry} onChange={e=>setMqttMessageExpiry(Number(e.target.value))} title="Message expiry seconds" placeholder="Expiry seconds"/>
                <label className="check-inline"><input type="checkbox" checked={mqttPayloadFormat} onChange={e=>setMqttPayloadFormat(e.target.checked)}/> UTF-8 payload</label>
              </div>}
            </> : protocol === "SSE" ? <>
              <div className="url-row"><div className="grpc-pill">SSE</div><input dir="ltr" className="url-input" value={active.url} onChange={e=>update({url:e.target.value})} placeholder="https://api.example.com/events"/><button className="send-btn" onClick={handleSend}><Play size={14} fill="currentColor"/>{protocolSessionId ? t("Disconnect") : t("Connect")}</button></div>
              <div className="protocol-compose"><input dir="ltr" value={sseLastEventId} onChange={e=>setSseLastEventId(e.target.value)} placeholder="Last-Event-ID (optional)"/><label className="check-inline"><input type="checkbox" checked={sseAutoReconnect} onChange={e=>setSseAutoReconnect(e.target.checked)}/> {t("Auto reconnect")}</label><span className="protocol-hint">{t("Live event stream")}</span></div>
            </> : protocol === "TCP" || protocol === "UDP" ? <>
              <div className="url-row"><div className="grpc-pill">{protocol}</div><input dir="ltr" className="url-input" value={active.url} onChange={e=>update({url:e.target.value})} placeholder={protocol === "TCP" ? "tcp://127.0.0.1:9000" : "udp://127.0.0.1:9001"}/><button className="send-btn" onClick={handleSend}><Play size={14} fill="currentColor"/>{protocolSessionId ? t("Disconnect") : t("Connect")}</button></div>
              {protocol === "TCP" && <div className="protocol-compose"><label className="check-inline"><input type="checkbox" checked={socketTls} onChange={e=>setSocketTls(e.target.checked)}/> TLS / mTLS</label><input value={socketServerName} onChange={e=>setSocketServerName(e.target.value)} placeholder="TLS server name (optional)"/></div>}
              <div className="protocol-compose"><input dir="ltr" value={socketPayload} onChange={e=>setSocketPayload(e.target.value)} placeholder={t("Payload")}/><select value={socketEncoding} onChange={e=>setSocketEncoding(e.target.value as "text" | "hex")}><option value="text">{t("Text")}</option><option value="hex">{t("Hex")}</option></select><button className="secondary-btn" onClick={sendSocketPayload} disabled={!protocolSessionId}>{t("Send message")}</button></div>
            </> : <>
              <div className="url-row">
                <select className={`method-select ${active.method.toLowerCase()}`} value={active.method} onChange={e => update({method:e.target.value})}>
                  {["GET","POST","PUT","PATCH","DELETE","HEAD","OPTIONS"].map(m=><option key={m}>{m}</option>)}
                </select>
                <input dir="ltr" className="url-input" value={active.url} onChange={e => update({url:e.target.value})} placeholder="https://api.example.com/v1/resource"/>
                <button className="send-btn" onClick={handleSend} disabled={loading}><Play size={14} fill="currentColor"/>{loading ? t("Sending...") : "Send"}</button>
              </div>
            </>}

            <div className="editor-tabs">
              {["Params","Headers","Auth","Body","Scripts"].map(tabName=><button key={tabName} className={tab===tabName?"active":""} onClick={()=>setTab(tabName)}>{t(tabName)}{tabName==="Headers" && <span className="count">{active.headers.filter(h=>h.enabled).length}</span>}</button>)}
            </div>
            <div className="editor-panel">
              {tab === "Headers" && <div className="headers-editor">
                <div className="table-head"><span>Key</span><span>Value</span><span/></div>
                {active.headers.map((h,i)=><div className="header-line" key={i}>
                  <input type="checkbox" checked={h.enabled} onChange={e=>updateHeader(i,{enabled:e.target.checked})}/>
                  <input value={h.key} onChange={e=>updateHeader(i,{key:e.target.value})} placeholder={t("Header name")}/>
                  <input value={h.value} onChange={e=>updateHeader(i,{value:e.target.value})} placeholder={t("Value")}/>
                  <button className="icon-btn tiny" onClick={()=>removeHeader(i)}><Trash2 size={13}/></button>
                </div>)}
                <button className="add-row" onClick={addHeader}><Plus size={13}/> {t("Add header")}</button>
              </div>}
              {tab === "Body" && <div className={`body-editor ${protocol === "gRPC" && grpcBodyMode === "form" ? "grpc-body-editor" : ""}`}>
                <div className="body-toolbar">
                  <span>{protocol === "gRPC" ? (lang === "fa" ? "ورودی درخواست gRPC" : "gRPC Request") : protocol==="SOAP"?"XML":protocol==="GraphQL"?"GraphQL":protocol==="REST" && httpBodyMode==="multipart"?"multipart/form-data":protocol==="REST" && httpBodyMode==="urlencoded"?"application/x-www-form-urlencoded":protocol==="REST" && httpBodyMode==="none"?(lang==="fa"?"بدون بدنه":"No body"):t("JSON / Raw")}</span>
                  <div className="body-toolbar-actions">
                    {protocol === "REST" && <label className="http-body-mode">
                      <span>{lang === "fa" ? "نوع بدنه" : "Body type"}</span>
                      <select value={httpBodyMode} onChange={event => updateHttpRequestConfig({ bodyMode: event.target.value as "none" | "raw" | "urlencoded" | "multipart" })}>
                        <option value="none">{t("None")}</option>
                        <option value="raw">{t("Raw")}</option>
                        <option value="urlencoded">x-www-form-urlencoded</option>
                        <option value="multipart">form-data</option>
                      </select>
                    </label>}
                    {protocol === "gRPC" && <div className="grpc-body-mode-switch">
                      <button className={grpcBodyMode === "form" ? "active" : ""} onClick={() => setGrpcBodyMode("form")}>{lang === "fa" ? "فرم" : "Form"}</button>
                      <button className={grpcBodyMode === "json" ? "active" : ""} onClick={() => {setGrpcFieldDrafts({});setGrpcBodyMode("json");}}>JSON</button>
                    </div>}
                    {((protocol === "gRPC" && grpcBodyMode === "json") || (protocol === "REST" && httpBodyMode === "raw") || !["gRPC","REST"].includes(protocol)) && <button className="text-btn" onClick={()=>{try{update({body:JSON.stringify(JSON.parse(active.body),null,2)});}catch{setToast("Body is not valid JSON");}}}><Braces size={13}/> Format</button>}
                  </div>
                </div>
                {protocol === "gRPC" && grpcBodyMode === "form" && currentMethod ? (
                  currentMethod.inputFields?.length ? <div className="grpc-form-scroll">
                    <div className="grpc-form-intro">
                      <div><b>{currentMethod.inputType}</b><span>{lang === "fa" ? "فیلدهای ورودی از فایل Proto استخراج شده‌اند." : "Fields were generated automatically from the imported Proto schema."}</span></div>
                      <small>{currentMethod.inputFields.length} {lang === "fa" ? "فیلد سطح اول" : "top-level fields"}</small>
                    </div>
                    {currentMethod.clientStreaming ? <div className="grpc-stream-messages">
                      {(Array.isArray(grpcBodyValue) ? grpcBodyValue : []).map((message: Record<string, any>, index: number) => <fieldset className="grpc-stream-message" key={index}>
                        <legend>{lang === "fa" ? `پیام شماره ${index + 1}` : `Message ${index + 1}`}</legend>
                        <button type="button" className="grpc-remove-message" onClick={() => update({body:JSON.stringify((Array.isArray(grpcBodyValue) ? grpcBodyValue : []).filter((_:unknown,itemIndex:number)=>itemIndex!==index),null,2)})}><Trash2 size={12}/>{t("Remove message")}</button>
                        <div className="grpc-generated-fields">{currentMethod.inputFields.map(field => renderGrpcField(field,message ?? {},[index],currentMethod.inputFields))}</div>
                      </fieldset>)}
                      <button type="button" className="secondary-btn grpc-add-message" onClick={() => update({body:JSON.stringify([...(Array.isArray(grpcBodyValue) ? grpcBodyValue : []),{}],null,2)})}><Plus size={13}/>{t("Add stream message")}</button>
                    </div> : <div className="grpc-generated-fields">
                      {currentMethod.inputFields.map(field => renderGrpcField(field,grpcBodyValue as Record<string,any>,[],currentMethod.inputFields))}
                    </div>}
                  </div> : <div className="grpc-form-empty">
                    <FileCode2 size={20}/>
                    <b>{lang === "fa" ? "ساختار فیلدها در دسترس نیست" : "Input field schema is unavailable"}</b>
                    <span>{lang === "fa" ? "برای استفاده از فرم خودکار، فایل Proto را وارد کن یا از ویرایشگر JSON استفاده کن." : "Import a .proto file to generate the request form, or switch to JSON mode."}</span>
                    <button className="secondary-btn" onClick={() => setGrpcBodyMode("json")}>{t("Open JSON editor")}</button>
                  </div>
                ) : protocol === "REST" && httpBodyMode === "none" ? (
                  <div className="http-body-empty"><Braces size={20}/><b>{lang === "fa" ? "بدون بدنه" : "No request body"}</b><span>{t("The body is disabled for this request.")}</span></div>
                ) : protocol === "REST" && (httpBodyMode === "urlencoded" || httpBodyMode === "multipart") ? (
                  <div className="http-form-editor">
                    <div className="http-form-help">
                      {httpBodyMode === "multipart" ? t("Multipart fields support text values, files, repeated field names and per-file content types.") : t("Form fields are sent as application/x-www-form-urlencoded.")}
                    </div>
                    <div className="http-form-table-head"><span></span><span>{t("Field name")}</span><span>{t("Field value")}</span><span></span></div>
                    {httpFormFields.filter(field => httpBodyMode === "multipart" || field.kind === "text").map(field => <div className="http-form-row" key={field.id}>
                      <input type="checkbox" checked={field.enabled} onChange={event=>updateHttpFormField(field.id,{enabled:event.target.checked})}/>
                      <input className="http-form-name" value={field.name} onChange={event=>updateHttpFormField(field.id,{name:event.target.value})} placeholder={t("Field name")}/>
                      {httpBodyMode === "multipart" ? <>
                        <div className="http-form-value">
                          <select className="http-form-kind" value={field.kind} onChange={event=>updateHttpFormField(field.id,{kind:event.target.value as "text"|"file",filePath:undefined,fileName:undefined,value:""})}>
                            <option value="text">{t("Text")}</option><option value="file">{t("File")}</option>
                          </select>
                          {field.kind === "file" ? <div className="http-file-picker">
                            <button type="button" className="secondary-btn" onClick={()=>chooseHttpFormFile(field)}><Upload size={12}/>{field.fileName || t("Choose file")}</button>
                            {field.filePath && <small title={field.filePath}>{field.filePath}</small>}
                            <input value={field.fileName || ""} onChange={event=>updateHttpFormField(field.id,{fileName:event.target.value})} placeholder={t("File name")}/>
                            <input value={field.contentType || ""} onChange={event=>updateHttpFormField(field.id,{contentType:event.target.value})} placeholder={lang === "fa" ? "تشخیص خودکار MIME یا Content-Type" : "Auto-detect MIME or enter Content-Type"}/>
                          </div> : <input value={field.value} onChange={event=>updateHttpFormField(field.id,{value:event.target.value})} placeholder={t("Field value")}/>}
                        </div>
                      </> : <input className="http-form-text-value" value={field.value} onChange={event=>updateHttpFormField(field.id,{value:event.target.value})} placeholder={t("Field value")}/>}
                      <button type="button" className="icon-btn tiny danger-action" onClick={()=>removeHttpFormField(field.id)} title={t("Remove field")}><Trash2 size={13}/></button>
                    </div>)}
                    <div className="http-form-actions">
                      <button type="button" className="add-row" onClick={()=>addHttpFormField("text")}><Plus size={13}/>{t("Add field")}</button>
                      {httpBodyMode === "multipart" && <button type="button" className="secondary-btn" onClick={()=>addHttpFormField("file")}><Upload size={13}/>{lang === "fa" ? "افزودن فایل" : "Add file"}</button>}
                    </div>
                  </div>
                ) : <textarea dir="ltr" spellCheck={false} value={active.body} onChange={e=>{if(protocol==="gRPC")setGrpcFieldDrafts({});update({body:e.target.value});}} placeholder={protocol==="SOAP"?"<soap:Envelope>...</soap:Envelope>":protocol==="GraphQL"?"query {\\n  __typename\\n}":"{}"}/>}
              </div>}
              {tab === "Params" && <div className="params-editor"><div className="table-head params-head"><span>Key</span><span>Value</span><span/></div>{queryParams.map((param,index)=><div className="param-line" key={`query-param-${index}`}><input value={param.key} onChange={e=>mutateQueryParam(index,{key:e.target.value})} placeholder="Parameter"/><input value={param.value} onChange={e=>mutateQueryParam(index,{value:e.target.value})} placeholder="Value"/><button className="icon-btn tiny" onClick={()=>mutateQueryParam(index,null)}><Trash2 size={13}/></button></div>)}<button className="add-row" onClick={addQueryParam}><Plus size={13}/> {t("Add parameter")}</button></div>}
              {tab === "Auth" && <div className="auth-panel">
                <div className="auth-panel-header">
                  <div className="auth-panel-heading-icon"><ShieldCheck size={17}/></div>
                  <div className="auth-panel-heading-copy">
                    <b>{lang === "fa" ? "احراز هویت درخواست" : "Request authorization"}</b>
                    <span>{lang === "fa" ? "اعتبارنامه برای درخواست فعلی اعمال می‌شود." : "Credentials are applied to this request."}</span>
                  </div>
                  <span className={`auth-state-pill ${authType === "none" ? "muted" : "enabled"}`}>{authType === "none" ? (lang === "fa" ? "غیرفعال" : "Not set") : (lang === "fa" ? "فعال" : "Configured")}</span>
                </div>

                <label className="auth-type-select">
                  <span>{t("Authorization type")}</span>
                  <select value={authType} onChange={e=>setAuthType(e.target.value)}>
                    <option value="none">{t("Inherit / None")}</option>
                    <option value="bearer">{t("Bearer Token")}</option>
                    <option value="basic">{t("Basic Auth")}</option>
                    <option value="apiKey">{t("API Key")}</option>
                    <option value="oauth2">OAuth 2.0</option>
                  </select>
                </label>

                {authType === "none" && <div className="auth-empty-state">
                  <ShieldCheck size={22}/>
                  <b>{lang === "fa" ? "احراز هویت تنظیم نشده است" : "No authorization configured"}</b>
                  <span>{lang === "fa" ? "برای افزودن اعتبارنامه، نوع احراز هویت را انتخاب کن." : "Choose an authorization type to add credentials to this request."}</span>
                </div>}

                {authType === "bearer" && <div className="auth-credential-card">
                  <label className="auth-field">
                    <span>{lang === "fa" ? "Bearer Token" : "Bearer token"}</span>
                    <div className="auth-input-shell">
                      <input dir="ltr" type={showAuthToken ? "text" : "password"} value={authToken} onChange={e=>setAuthToken(e.target.value)} placeholder="{{accessToken}}"/>
                      <button type="button" className="auth-input-action" onClick={()=>setShowAuthToken(value=>!value)} title={showAuthToken ? (lang === "fa" ? "مخفی کردن توکن" : "Hide token") : (lang === "fa" ? "نمایش توکن" : "Show token")}>{showAuthToken ? <EyeOff size={14}/> : <Eye size={14}/>}</button>
                    </div>
                    <small>{lang === "fa" ? "توکن به‌صورت خودکار در هدر Authorization ارسال می‌شود." : "Wirebench sends this as an Authorization: Bearer header."}</small>
                  </label>
                </div>}

                {authType === "basic" && <div className="auth-credential-card">
                  <div className="auth-grid">
                    <label className="auth-field"><span>{t("Username")}</span><input dir="auto" value={authUsername} onChange={e=>setAuthUsername(e.target.value)} placeholder={lang === "fa" ? "نام کاربری" : "Username"}/></label>
                    <label className="auth-field"><span>{t("Password")}</span><input dir="ltr" type="password" value={authPassword} onChange={e=>setAuthPassword(e.target.value)} placeholder="••••••••"/></label>
                  </div>
                  <small className="auth-help">{lang === "fa" ? "نام کاربری و رمز عبور با استاندارد HTTP Basic به هدر تبدیل می‌شوند." : "Username and password are encoded as an HTTP Basic Authorization header."}</small>
                </div>}

                {authType === "apiKey" && <div className="auth-credential-card">
                  <div className="auth-grid">
                    <label className="auth-field"><span>{lang === "fa" ? "نام هدر" : "Header name"}</span><input dir="ltr" value={apiKeyName} onChange={e=>setApiKeyName(e.target.value)} placeholder="X-API-Key"/></label>
                    <label className="auth-field"><span>{lang === "fa" ? "مقدار کلید API" : "API key value"}</span><input dir="ltr" type="password" value={apiKeyValue} onChange={e=>setApiKeyValue(e.target.value)} placeholder="{{apiKey}}"/></label>
                  </div>
                  <small className="auth-help">{lang === "fa" ? "کلید به‌صورت یک هدر سفارشی ارسال می‌شود." : "The key is sent as a custom HTTP header."}</small>
                </div>}

                {authType === "oauth2" && <div className="auth-credential-card auth-oauth-card">
                  <div className="oauth-panel">
                    <label><span>{t("Grant type")}</span><select value={oauthGrant} onChange={e=>setOauthGrant(e.target.value as any)}><option value="pkce">{t("Authorization Code + PKCE")}</option><option value="client_credentials">{t("Client Credentials")}</option></select></label>
                    <label><span>{t("Authorization URL")}</span><input dir="ltr" value={oauthAuthorizationUrl} onChange={e=>setOauthAuthorizationUrl(e.target.value)} placeholder="https://identity.example.com/authorize"/></label>
                    <label><span>{t("Token URL")}</span><input dir="ltr" value={oauthTokenUrl} onChange={e=>setOauthTokenUrl(e.target.value)} placeholder="https://identity.example.com/token"/></label>
                    <label><span>{t("Client ID")}</span><input dir="ltr" value={oauthClientId} onChange={e=>setOauthClientId(e.target.value)} placeholder="client_id"/></label>
                    <label><span>{t("Client Secret")}</span><input dir="ltr" type="password" value={oauthClientSecret} onChange={e=>setOauthClientSecret(e.target.value)} placeholder="••••••••"/></label>
                    <label><span>{t("Redirect URI")}</span><input dir="ltr" value={oauthRedirectUri} onChange={e=>setOauthRedirectUri(e.target.value)}/></label>
                    <label className="auth-oauth-wide"><span>{t("Scopes")}</span><input dir="ltr" value={oauthScopes} onChange={e=>setOauthScopes(e.target.value)}/></label>
                    {oauthGrant === "pkce" ? <>
                      <button className="secondary-btn auth-oauth-wide" onClick={prepareOAuth}>{t("1. Authorize in browser")}</button>
                      {oauthAuthUrl && <div className="settings-note auth-oauth-wide"><a href={oauthAuthUrl} target="_blank" rel="noreferrer">Open authorization URL</a></div>}
                      <label><span>{t("Authorization code")}</span><input dir="ltr" value={oauthCode} onChange={e=>setOauthCode(e.target.value)}/></label>
                      <label><span>{t("Returned state")}</span><input dir="ltr" value={oauthReturnedState} onChange={e=>setOauthReturnedState(e.target.value)}/></label>
                      <button className="secondary-btn auth-oauth-wide" onClick={exchangeOAuthCode}>{t("2. Exchange code for token")}</button>
                    </> : <button className="secondary-btn auth-oauth-wide" onClick={requestClientCredentials}>{t("Request access token")}</button>}
                    <label><span>{t("Access token")}</span><input dir="ltr" type="password" value={authToken} onChange={e=>setAuthToken(e.target.value)}/></label>
                    <label><span>{t("Refresh token")}</span><input dir="ltr" type="password" value={oauthRefreshToken} onChange={e=>setOauthRefreshToken(e.target.value)}/></label>
                    <button className="secondary-btn" onClick={refreshOAuthToken} disabled={!oauthRefreshToken}>{t("Refresh token")}</button>
                  </div>
                </div>}

                {authType !== "none" && <div className="auth-security-note"><ShieldCheck size={13}/><span>{lang === "fa" ? "اعتبارنامه‌ها را در خروجی‌های قابل اشتراک قرار نده. برای مقادیر حساس از Secret Vault یا متغیرهای محیطی استفاده کن." : "Avoid placing credentials in shareable exports. Use Secret Vault or environment variables for sensitive values."}</span></div>}
              </div>}
              {tab === "Scripts" && <div className="scripts-editor">
                <label>{t("Pre-request (Rhai)")}<textarea spellCheck={false} value={scriptPre} onChange={e=>{setScriptPre(e.target.value);update({preScript:e.target.value});}} placeholder={'// Runs before the request\nset_env("runId", "test-001");'}/></label>
                <label>{t("Post-response / Assertions (Rhai)")}<textarea spellCheck={false} value={scriptPost} onChange={e=>{setScriptPost(e.target.value);update({postScript:e.target.value});}} placeholder={'// Example assertion\nif response["status"] != 200 { throw "Expected HTTP 200"; }'}/></label>
                <div className="script-output">{scriptOutput || "Scripts run automatically before and after HTTP/gRPC requests."}</div>
              </div>}
            </div>
          </section>

          <section className="response-area">
            <div className="response-heading"><div className="response-title"><Activity size={15}/> {t("Response")}</div>
              {status !== undefined && <div className="response-metrics"><span className={status>=200&&status<300?"status-ok":"status-bad"}>{grpcResult ? "gRPC OK" : `${status} ${result?.statusText ?? ""}`}</span>{timingTrace ? <button className="timing-trigger" onClick={()=>setShowTimingTrace(true)} title={lang === "fa" ? "نمایش جزئیات زمان‌بندی" : "View request timing breakdown"}><Clock3 size={12}/>{elapsed} ms <span>Trace</span></button> : <span><Clock3 size={12}/>{elapsed} ms</span>}<span><Braces size={12}/>{formatBytes(size)}</span></div>}
            </div>
            <div className="response-tabs">{["Pretty","Raw","Headers","Cookies"].map(tabName=><button key={tabName} className={responseTab===tabName?"active":""} onClick={()=>setResponseTab(tabName)}>{t(tabName)}</button>)}
              <div className="response-tab-spacer"/>{liveProtocols && <button className="text-btn" onClick={()=>setProtocolEvents([])}>{t("Clear log")}</button>}<button className="icon-btn tiny" title={lang === "fa" ? "کپی پاسخ" : "Copy response"} onClick={()=>navigator.clipboard.writeText(responseBody)}><Copy size={13}/></button>
            </div>
            <div className="response-content">
              {error ? <div className="error-view"><CircleHelp size={18}/><div><b>{t("Request failed")}</b><p>{error}</p></div></div> :
               responseBody ? responseTab === "Headers" ? <pre>{JSON.stringify(result?.headers ?? [],null,2)}</pre> :
                 responseTab === "Cookies" ? <div className="empty-panel inline">No response cookies exposed in this build.</div> :
                 <pre dir="ltr" className="code-response">{responseTab==="Pretty" ? pretty(responseBody) : responseBody}</pre> :
                 <div className="response-empty"><div className="response-empty-icon"><SquareTerminal size={25}/></div><b>{t("Ready when you are")}</b><span>{t("Send a request to inspect its response, headers and timing.")}</span></div>}
            </div>
            <div className="response-footer"><span><span className="status-dot"/> {t("Ready")}</span><span>{t("Wirebench Engine · Local")}</span></div>
          </section>
        </main>
      </div>

      <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={e=>importFile(e.target.files?.[0])}/>
      <input ref={protoRef} type="file" accept=".proto,text/plain" hidden onChange={e=>loadProto(e.target.files?.[0])}/>
      <input ref={wsdlRef} type="file" accept=".wsdl,.xml,text/xml,application/xml" hidden onChange={e=>importWsdlFile(e.target.files?.[0])}/>

      {showTimingTrace && timingTrace && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowTimingTrace(false);}}><div className="modal timing-modal">
        <div className="modal-head"><div><b>{lang === "fa" ? "ردیابی زمان درخواست" : "Request timing trace"}</b><span>{timingTrace.endpoint}</span></div><button className="icon-btn" onClick={()=>setShowTimingTrace(false)}><X size={17}/></button></div>
        <div className="timing-total"><div><small>{lang === "fa" ? "زمان کل" : "Total time"}</small><strong>{timingTrace.totalMs.toFixed(2)} ms</strong></div><div><small>{lang === "fa" ? "اندازه پاسخ" : "Response size"}</small><strong>{formatBytes(timingTrace.sizeBytes)}</strong></div></div>
        <div className="timing-phases">{timingTrace.phases.map((phase,index)=>{const max=Math.max(timingTrace.totalMs,0.01);const width=Math.max(phase.value>0?1:0,phase.value/max*100);return <div className="timing-phase" key={phase.name}><div className="timing-phase-meta"><div><b>{phase.name}</b><small>{phase.label}</small></div><strong>{phase.value.toFixed(2)} ms</strong></div><div className="timing-track"><i style={{width:`${width}%`}} data-phase={index}/></div></div>;})}</div>
        <div className="timing-addresses"><b>{lang === "fa" ? "آدرس‌های DNS" : "Resolved addresses"}</b>{timingTrace.dnsPerformed ? (timingTrace.resolvedAddresses.length ? timingTrace.resolvedAddresses.map((address: string)=><code key={address}>{address}</code>) : <span>{lang === "fa" ? "DNS مستقل نتیجه نداد یا توسط Resolver داخلی انجام شده است." : "No independent DNS result; the native resolver may handle it."}</span>) : <span>{lang === "fa" ? "ورودی IP بوده است؛ DNS لازم نبود." : "The endpoint is an IP address; DNS was not required."}</span>}</div>
        <div className="timing-note">{timingTrace.note}</div>
        <div className="modal-actions"><button className="send-btn modal-primary" onClick={()=>setShowTimingTrace(false)}>{lang === "fa" ? "بستن" : "Close"}</button></div>
      </div></div>}

      {showImport && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowImport(false);}}><div className="modal">
        <div className="modal-head"><div><b>{t("Import collection")}</b><span>{t("Bring your existing API requests into Wirebench.")}</span></div><button className="icon-btn" onClick={()=>setShowImport(false)}><X size={17}/></button></div>
        <div className="import-options"><button onClick={()=>fileRef.current?.click()}><div className="import-icon postman">P</div><div><b>{t("Postman Collection")}</b><span>{t("Import Postman v2.1 JSON exports")}</span></div><ChevronDown size={15}/></button><button onClick={()=>fileRef.current?.click()}><div className="import-icon hopps">H</div><div><b>{t("Hoppscotch Collection")}</b><span>{t("Import Hoppscotch JSON exports")}</span></div><ChevronDown size={15}/></button><button onClick={()=>fileRef.current?.click()}><div className="import-icon openapi">{`{}`}</div><div><b>{t("OpenAPI / Swagger")}</b><span>{t("Import OpenAPI JSON")}</span></div><ChevronDown size={15}/></button><button onClick={()=>fileRef.current?.click()}><div className="import-icon native"><Layers3 size={17}/></div><div><b>Wirebench Native</b><span>{lang === "fa" ? "بازیابی نسخه پشتیبان کامل Wirebench" : "Restore a full Wirebench backup"}</span></div><ChevronDown size={15}/></button></div>
        <button className="secondary-btn wsdl-import" onClick={()=>wsdlRef.current?.click()}><FileCode2 size={14}/> {t("Import WSDL / SOAP operations")}</button>
        <div className="modal-foot">{t("Imported requests are stored locally in this workspace.")} {t("OpenAPI endpoints are converted into REST requests.")}</div>
      </div></div>}

      {showExport && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowExport(false);}}><div className="modal export-modal">
        <div className="modal-head"><div><b>{lang === "fa" ? "خروجی گرفتن از مجموعه" : "Export collection"}</b><span>{lang === "fa" ? "فرمت مناسب مقصد را انتخاب کن." : "Choose a format for the tool you want to use."}</span></div><button className="icon-btn" onClick={()=>setShowExport(false)}><X size={17}/></button></div>
        <div className="export-options">
          <button className={exportFormat === "postman" ? "export-option selected" : "export-option"} onClick={()=>setExportFormat("postman")}><span className="export-format-icon postman">P</span><span><b>Postman Collection 2.1</b><small>{lang === "fa" ? "برای انتقال درخواست‌های REST به Postman" : "Export REST requests for Postman"}</small></span><i>{exportFormat === "postman" ? "✓" : ""}</i></button>
          <button className={exportFormat === "hoppscotch" ? "export-option selected" : "export-option"} onClick={()=>setExportFormat("hoppscotch")}><span className="export-format-icon hopps">H</span><span><b>Hoppscotch Collection</b><small>{lang === "fa" ? "برای انتقال درخواست‌های HTTP به Hoppscotch" : "Export HTTP requests for Hoppscotch"}</small></span><i>{exportFormat === "hoppscotch" ? "✓" : ""}</i></button>
          <button className={exportFormat === "openapi" ? "export-option selected" : "export-option"} onClick={()=>setExportFormat("openapi")}><span className="export-format-icon openapi">{`{}`}</span><span><b>OpenAPI 3.1</b><small>{lang === "fa" ? "مستندات API از درخواست‌های REST" : "Generate an OpenAPI document from REST requests"}</small></span><i>{exportFormat === "openapi" ? "✓" : ""}</i></button>
          <button className={exportFormat === "native" ? "export-option selected" : "export-option"} onClick={()=>setExportFormat("native")}><span className="export-format-icon native"><Layers3 size={17}/></span><span><b>Wirebench Native</b><small>{lang === "fa" ? "پشتیبان‌گیری کامل؛ شامل پروتکل‌ها، پوشه‌ها و اسکریپت‌ها" : "Full backup including protocols, folders and scripts"}</small></span><i>{exportFormat === "native" ? "✓" : ""}</i></button>
        </div>
        <div className="modal-actions"><button className="secondary-btn" onClick={()=>setShowExport(false)}>{lang === "fa" ? "انصراف" : "Cancel"}</button><button className="send-btn modal-primary" onClick={performExport}><ArrowDownToLine size={14}/>{lang === "fa" ? "ساخت فایل خروجی" : "Export file"}</button></div>
      </div></div>}

      {showWorkspace && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowWorkspace(false);}}><div className="modal workspace-modal">
        <div className="modal-head"><div><b>{lang === "fa" ? "مدیریت فضاهای کاری" : "Workspace manager"}</b><span>{lang === "fa" ? "هر فضای کاری مجموعه درخواست‌ها و پوشه‌های مستقل دارد." : "Each workspace has its own requests, folders and open tabs."}</span></div><button className="icon-btn" onClick={()=>setShowWorkspace(false)}><X size={17}/></button></div>
        <div className="workspace-list">{workspaceList.map(workspace => <div key={workspace.id} className={workspace.id === workspaceId ? "workspace-item current" : "workspace-item"}><button onClick={()=>switchWorkspace(workspace.id)}><Layers3 size={15}/><span>{workspace.name}</span>{workspace.id === workspaceId && <Check size={14}/>}</button></div>)}</div>
        <div className="workspace-summary"><span>{lang === "fa" ? "درخواست‌های ذخیره‌شده" : "Saved requests"}</span><b>{requests.length}</b><span>{lang === "fa" ? "پوشه‌ها" : "Folders"}</span><b>{folders.length}</b><span>{lang === "fa" ? "تب‌های باز" : "Open tabs"}</span><b>{openTabs.length}</b></div>
        <div className="modal-actions workspace-actions"><button className="secondary-btn" onClick={createWorkspace}><Plus size={13}/>{lang === "fa" ? "فضای کاری جدید" : "New workspace"}</button><button className="secondary-btn" onClick={renameWorkspace}><Pencil size={13}/>{lang === "fa" ? "تغییر نام" : "Rename"}</button><button className="secondary-btn danger-action" onClick={deleteWorkspace} disabled={workspaceList.length <= 1}><Trash2 size={13}/>{lang === "fa" ? "حذف فضا" : "Delete"}</button></div>
      </div></div>}

      {showProto && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowProto(false);}}><div className="modal">
        <div className="modal-head"><div><b>{t("Load Protocol Buffers")}</b><span>{t("Import a .proto file and discover services and methods.")}</span></div><button className="icon-btn" onClick={()=>setShowProto(false)}><X size={17}/></button></div>
        <div className="proto-drop" onClick={()=>protoRef.current?.click()}><FileCode2 size={25}/><b>{t("Choose .proto file")}</b><span>{protoName || t("Select a file from your computer")}</span></div>
        <label className="field-label">{t("Additional import directory (optional)")}<input value={includeDir} onChange={e=>setIncludeDir(e.target.value)} placeholder="C:\projects\my-service\proto"/></label>
        <div className="modal-foot">{t("Proto files are compiled locally. Imported definitions are not uploaded.")}</div>
      </div></div>}
      {toast && <div className="toast"><Check size={14}/>{toast}</div>}
    </div>
  );
}

function pretty(body: string) {
  try { return JSON.stringify(JSON.parse(body), null, 2); } catch { return body; }
}
function formatBytes(n: number) {
  if (!Number.isFinite(n)) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024*1024) return `${(n/1024).toFixed(1)} KB`;
  return `${(n/1024/1024).toFixed(2)} MB`;
}

export default App;
