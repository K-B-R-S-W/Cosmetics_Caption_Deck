import { randomUUID } from "node:crypto";

export type CspBuildOptions = {
  nonce: string;
  nodeEnv?: string;
  vercelEnv?: string;
  supabaseUrl?: string;
  sentryDsn?: string;
  /** Bucket origins for stored videos: uploads and downloads (connect-src) and thumbnails (img-src). */
  storageOrigins?: string[];
};

export type CspHeaderOptions = {
  nodeEnv?: string;
  vercelEnv?: string;
  cspMode?: string;
};

export const CSP_ENFORCED_HEADER = "Content-Security-Policy";
export const CSP_REPORT_ONLY_HEADER = "Content-Security-Policy-Report-Only";

export function selectCspHeaderName({
  nodeEnv,
  cspMode,
}: CspHeaderOptions):
  | typeof CSP_ENFORCED_HEADER
  | typeof CSP_REPORT_ONLY_HEADER {
  return nodeEnv === "production" && cspMode !== "report-only"
    ? CSP_ENFORCED_HEADER
    : CSP_REPORT_ONLY_HEADER;
}

export function createCspNonce(): string {
  return Buffer.from(randomUUID()).toString("base64");
}

function getSupabaseConnectSources(supabaseUrl?: string): string[] {
  if (!supabaseUrl) return [];

  try {
    const url = new URL(supabaseUrl);
    if (url.protocol !== "https:") return [];

    return [url.origin, `wss://${url.host}`];
  } catch {
    return [];
  }
}

export function buildContentSecurityPolicy({
  nonce,
  nodeEnv,
  supabaseUrl,
  sentryDsn,
  storageOrigins = [],
}: CspBuildOptions): string {
  const isDevelopment = nodeEnv === "development";

  const scriptSources = [
    "'self'",
    `'nonce-${nonce}'`,
    "'strict-dynamic'",
    // The person cut-out model (behind-the-person titles) is WebAssembly. This allows
    // compiling WebAssembly only; JavaScript eval stays blocked.
    "'wasm-unsafe-eval'",
    ...(isDevelopment ? ["'unsafe-eval'"] : []),
  ];
  const styleSources = [
    "'self'",
    // Next.js development injects inline styles; deployed builds use a nonce.
    ...(isDevelopment ? ["'unsafe-inline'"] : [`'nonce-${nonce}'`]),
  ];
  const connectSources = [
    "'self'",
    ...getSupabaseConnectSources(supabaseUrl),
    ...sentryConnectSources(sentryDsn),
    ...storageOrigins,
    // Next.js development HMR uses a same-host WebSocket.
    ...(isDevelopment ? ["ws:"] : []),
  ];
  const imageSources = [
    "'self'",
    // Local previews and canvas inputs may use object/data URLs.
    "blob:",
    "data:",
    ...storageOrigins,
  ];

  const directives = [
    "default-src 'self'",
    `script-src ${scriptSources.join(" ")}`,
    "script-src-attr 'none'",
    `style-src ${styleSources.join(" ")}`,
    `connect-src ${connectSources.join(" ")}`,
    `img-src ${imageSources.join(" ")}`,
    // Uploaded video playback uses local object URLs.
    "media-src 'self' blob:",
    // Waveform and Mediabunny workers use Blob module URLs. WebCodecs itself
    // does not require an additional CSP source.
    "worker-src 'self' blob:",
    // CaptionDeck fonts are served from /fonts.
    "font-src 'self'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "manifest-src 'self'",
    ...(!isDevelopment ? ["upgrade-insecure-requests"] : []),
  ];

  return `${directives.join("; ")};`;
}

export function sentryConnectSources(dsn?: string): string[] {
  if (!dsn) return [];
  try {
    const url = new URL(dsn);
    return url.protocol === "https:" && !url.port && /^o\d+\.ingest(?:\.(?:de|us))?\.sentry\.io$/.test(url.hostname) ? [url.origin] : [];
  } catch { return []; }
}
