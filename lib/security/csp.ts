import { randomUUID } from "node:crypto";

export type CspBuildOptions = {
  nonce: string;
  nodeEnv?: string;
  vercelEnv?: string;
  supabaseUrl?: string;
};

export const CSP_REPORT_ONLY_HEADER = "Content-Security-Policy-Report-Only";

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
  vercelEnv,
  supabaseUrl,
}: CspBuildOptions): string {
  const isDevelopment = nodeEnv === "development";
  const isPreview = vercelEnv === "preview";

  const scriptSources = [
    "'self'",
    `'nonce-${nonce}'`,
    ...(!isPreview ? ["'strict-dynamic'"] : []),
    ...(isDevelopment ? ["'unsafe-eval'"] : []),
    ...(isPreview ? ["https://vercel.live"] : []),
  ];
  const styleSources = [
    "'self'",
    // A nonce makes unsafe-inline ineffective in CSP3, so environments that
    // require inline style injection use the allowance instead of the nonce.
    ...(isDevelopment || isPreview
      ? ["'unsafe-inline'"]
      : [`'nonce-${nonce}'`]),
    ...(isPreview ? ["https://vercel.live"] : []),
  ];
  const connectSources = [
    "'self'",
    ...getSupabaseConnectSources(supabaseUrl),
    // Next.js development HMR uses a same-host WebSocket.
    ...(isDevelopment ? ["ws:"] : []),
    ...(isPreview ? ["https://vercel.live", "wss://ws-us3.pusher.com"] : []),
  ];
  const imageSources = [
    "'self'",
    // Local previews and canvas inputs may use object/data URLs.
    "blob:",
    "data:",
    ...(isPreview ? ["https://vercel.live", "https://vercel.com"] : []),
  ];
  const fontSources = [
    // CaptionDeck fonts are served from /fonts.
    "'self'",
    ...(isPreview ? ["https://vercel.live", "https://assets.vercel.com"] : []),
  ];
  const frameSources = isPreview ? ["https://vercel.live"] : ["'none'"];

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
    `font-src ${fontSources.join(" ")}`,
    `frame-src ${frameSources.join(" ")}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "manifest-src 'self'",
    ...(!isDevelopment ? ["upgrade-insecure-requests"] : []),
  ];

  return `${directives.join("; ")};`;
}
