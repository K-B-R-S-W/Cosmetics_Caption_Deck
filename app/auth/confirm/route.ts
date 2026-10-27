import { NextRequest, NextResponse } from "next/server";
import type { CookieOptions } from "@supabase/ssr";
import {
  isPasswordLinkInput,
  isPasswordLinkType,
  verifyLink,
} from "@/lib/auth/passwordServer";

export const dynamic = "force-dynamic";
const MAX_FORM_BYTES = 4096;
const SAFE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  "CDN-Cache-Control": "no-store",
  "Vercel-CDN-Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
};

function redirect(path: string): NextResponse {
  return new NextResponse(null, {
    status: 303,
    headers: { ...SAFE_HEADERS, Location: path },
  });
}

function failure(type: unknown, reason: "invalid" | "network" = "invalid") {
  const query = new URLSearchParams({ reason });
  if (isPasswordLinkType(type)) query.set("purpose", type);
  return redirect(`/auth/link-error?${query}`);
}

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("Origin");
  const fetchSite = request.headers.get("Sec-Fetch-Site");
  // Never let Fetch Metadata override a conflicting explicit Origin.
  if (fetchSite === "cross-site") return false;
  if (origin === null || origin === "null") return fetchSite === "same-origin";
  try {
    const url = new URL(request.url);
    const host = request.headers.get("Host");
    // Host is bounded comparison input only, never a redirect or emailed URL.
    return (
      origin === url.origin ||
      (host !== null &&
        /^[A-Za-z0-9.\-]{1,253}(:[0-9]{1,5})?$/.test(host) &&
        origin === `${url.protocol}//${host}`)
    );
  } catch {
    return false;
  }
}

async function readForm(request: Request): Promise<FormData> {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("INVALID_FORM");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_FORM_BYTES) {
        await reader.cancel();
        throw new Error("INVALID_FORM");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new Response(bytes, {
    headers: { "Content-Type": request.headers.get("Content-Type") ?? "" },
  }).formData();
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!sameOrigin(request)) return failure(undefined);
  let type: unknown;
  try {
    const form = await readForm(request);
    const hashes = form.getAll("token_hash");
    const types = form.getAll("type");
    type = types.length === 1 ? types[0] : undefined;
    const input = {
      tokenHash: hashes.length === 1 ? hashes[0] : undefined,
      type,
    };
    if (!isPasswordLinkInput(input)) return failure(type);
    const pending: { name: string; value: string; options: CookieOptions }[] =
      [];
    const sdkHeaders = new Headers();
    const result = await verifyLink(input, {
      getAll: () => request.cookies.getAll(),
      setAll(cookies, headers) {
        for (const cookie of cookies) {
          pending.push(cookie);
          request.cookies.set(cookie.name, cookie.value);
        }
        for (const [name, value] of Object.entries(headers))
          sdkHeaders.set(name, value);
      },
    });
    if (result.status !== "verified") return failure(type, result.status);
    const response = redirect("/auth/set-password");
    sdkHeaders.forEach((value, name) => response.headers.set(name, value));
    // SDK headers cannot weaken this route's explicit cache/referrer contract.
    for (const [name, value] of Object.entries(SAFE_HEADERS))
      response.headers.set(name, value);
    for (const cookie of pending)
      response.cookies.set(cookie.name, cookie.value, cookie.options);
    return response;
  } catch {
    return failure(type);
  }
}

// Link scanners and speculative navigation must never consume an OTP.
export async function GET(_request: NextRequest) {
  return redirect("/login");
}
export const HEAD = GET;
async function unsupported() {
  return new NextResponse(null, {
    status: 405,
    headers: { ...SAFE_HEADERS, Allow: "GET, HEAD, POST" },
  });
}
export const PUT = unsupported;
export const PATCH = unsupported;
export const DELETE = unsupported;
export const OPTIONS = unsupported;
