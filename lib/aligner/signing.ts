import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const ALIGNER_TIMESTAMP_HEADER = "X-Aligner-Timestamp";
export const ALIGNER_SIGNATURE_HEADER = "X-Aligner-Signature";
export const ALIGNER_MAX_SKEW_SECONDS = 300;

export type AlignerSignatureVerification =
  | Readonly<{ ok: true }>
  | Readonly<{
      ok: false;
      reason:
        | "missing_headers"
        | "invalid_timestamp"
        | "timestamp_out_of_range"
        | "invalid_signature_format"
        | "signature_mismatch";
    }>;

export function sha256Hex(body: string | Uint8Array): string {
  return createHash("sha256").update(body).digest("hex");
}

export function pathOnly(pathOrUrl: string): string {
  try {
    const url = new URL(pathOrUrl, "http://aligner.invalid");
    return url.pathname;
  } catch {
    const withoutQuery = pathOrUrl.split(/[?#]/, 1)[0];
    return withoutQuery.startsWith("/") ? withoutQuery : `/${withoutQuery}`;
  }
}

export function canonicalAlignerPayload(
  timestamp: number | string,
  method: string,
  path: string,
  rawBody: string | Uint8Array,
): string {
  return `v1:${timestamp}:${method.toUpperCase()}:${path}:${sha256Hex(rawBody)}`;
}

export function signAlignerRequest(
  secret: string,
  method: string,
  path: string,
  rawBody: string | Uint8Array,
  timestamp: number = Math.floor(Date.now() / 1000),
): Readonly<{ timestamp: string; signature: string }> {
  const signature = createHmac("sha256", secret)
    .update(canonicalAlignerPayload(timestamp, method, pathOnly(path), rawBody))
    .digest("hex");
  return { timestamp: String(timestamp), signature };
}

export function verifyAlignerRequest(input: Readonly<{
  secret: string;
  method: string;
  path: string;
  rawBody: string | Uint8Array;
  timestamp: string | null;
  signature: string | null;
  nowSeconds?: number;
  maxSkewSeconds?: number;
}>): AlignerSignatureVerification {
  if (!input.timestamp || !input.signature) {
    return { ok: false, reason: "missing_headers" };
  }
  if (!/^\d{1,15}$/.test(input.timestamp)) {
    return { ok: false, reason: "invalid_timestamp" };
  }
  const timestamp = Number(input.timestamp);
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - timestamp) > (input.maxSkewSeconds ?? ALIGNER_MAX_SKEW_SECONDS)) {
    return { ok: false, reason: "timestamp_out_of_range" };
  }
  if (!/^[0-9a-fA-F]{64}$/.test(input.signature)) {
    return { ok: false, reason: "invalid_signature_format" };
  }
  const expected = createHmac("sha256", input.secret)
    .update(canonicalAlignerPayload(timestamp, input.method, pathOnly(input.path), input.rawBody))
    .digest();
  const received = Buffer.from(input.signature.toLowerCase(), "hex");
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    return { ok: false, reason: "signature_mismatch" };
  }
  return { ok: true };
}
