import { NextRequest, NextResponse } from "next/server";

import {
  buildContentSecurityPolicy,
  createCspNonce,
  CSP_ENFORCED_HEADER,
  CSP_REPORT_ONLY_HEADER,
  selectCspHeaderName,
} from "@/lib/security/csp";
import { storageOrigins } from "@/lib/storage/config";
import { withSupabaseSession } from "@/lib/supabase/proxy";

type ProxyContinuation = (
  request: NextRequest,
  requestHeaders: Headers,
) => NextResponse | Promise<NextResponse>;

function continueRequest(
  _request: NextRequest,
  requestHeaders: Headers,
): NextResponse {
  return NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
}

export async function withContentSecurityPolicy(
  request: NextRequest,
  next: ProxyContinuation = continueRequest,
): Promise<NextResponse> {
  const nonce = createCspNonce();
  const policy = buildContentSecurityPolicy({
    nonce,
    nodeEnv: process.env.NODE_ENV,
    vercelEnv: process.env.VERCEL_ENV,
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    sentryDsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
    storageOrigins: storageOrigins(),
  });
  const headerName = selectCspHeaderName({
    nodeEnv: process.env.NODE_ENV,
    vercelEnv: process.env.VERCEL_ENV,
    cspMode: process.env.CSP_MODE,
  });
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.delete(CSP_ENFORCED_HEADER);
  requestHeaders.delete(CSP_REPORT_ONLY_HEADER);
  requestHeaders.set(headerName, policy);

  const response = await next(request, requestHeaders);
  response.headers.delete(CSP_ENFORCED_HEADER);
  response.headers.delete(CSP_REPORT_ONLY_HEADER);
  response.headers.set(headerName, policy);
  return response;
}

export function proxy(request: NextRequest): Promise<NextResponse> {
  return withContentSecurityPolicy(request, (nextRequest, requestHeaders) =>
    withSupabaseSession(nextRequest, requestHeaders, continueRequest),
  );
}

export const config = {
  matcher: [
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
