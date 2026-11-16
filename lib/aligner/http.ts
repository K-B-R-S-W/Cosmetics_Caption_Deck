import "server-only";

import {
  ALIGNER_SIGNATURE_HEADER,
  ALIGNER_TIMESTAMP_HEADER,
  verifyAlignerRequest,
} from "./signing";

export const ALIGNER_MAX_BODY_BYTES = 1_048_576;
export const ALIGNER_NO_STORE = { "Cache-Control": "no-store" } as const;

export type AlignerBodyRead =
  | Readonly<{ ok: true; raw: string; json: Record<string, unknown> }>
  | Readonly<{ ok: false; response: Response }>;

export function alignerJson(
  body: Record<string, unknown>,
  status: number,
): Response {
  return Response.json(body, { status, headers: ALIGNER_NO_STORE });
}

export async function readAlignerBody(
  request: Request,
  secret: string,
): Promise<AlignerBodyRead> {
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > ALIGNER_MAX_BODY_BYTES) {
    return {
      ok: false,
      response: alignerJson({ errorCode: "BODY_TOO_LARGE" }, 413),
    };
  }
  const verification = verifyAlignerRequest({
    secret,
    method: request.method,
    path: new URL(request.url).pathname,
    rawBody: raw,
    timestamp: request.headers.get(ALIGNER_TIMESTAMP_HEADER),
    signature: request.headers.get(ALIGNER_SIGNATURE_HEADER),
  });
  if (!verification.ok) {
    return {
      ok: false,
      response: alignerJson({ errorCode: "UNAUTHORIZED" }, 401),
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      ok: false,
      response: alignerJson({ errorCode: "INVALID_JSON" }, 400),
    };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      ok: false,
      response: alignerJson({ errorCode: "INVALID_JSON" }, 400),
    };
  }
  return { ok: true, raw, json: parsed as Record<string, unknown> };
}

export function stringField(
  record: Record<string, unknown>,
  key: string,
): string | null {
  const value = record[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}
