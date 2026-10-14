import { NextRequest, NextResponse } from "next/server";

import {
  buildContentSecurityPolicy,
  createCspNonce,
  CSP_REPORT_ONLY_HEADER,
} from "@/lib/security/csp";

type ProxyContinuation = (
  request: NextRequest,
  requestHeaders: Headers
) => NextResponse | Promise<NextResponse>;

function continueRequest(
  _request: NextRequest,
  requestHeaders: Headers
): NextResponse {
  return NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
}

export async function withContentSecurityPolicy(
  request: NextRequest,
  next: ProxyContinuation = continueRequest
): Promise<NextResponse> {
  const nonce = createCspNonce();
  const policy = buildContentSecurityPolicy({
    nonce,
    nodeEnv: process.env.NODE_ENV,
    vercelEnv: process.env.VERCEL_ENV,
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
  });
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set(CSP_REPORT_ONLY_HEADER, policy);

  const response = await next(request, requestHeaders);
  response.headers.set(CSP_REPORT_ONLY_HEADER, policy);
  return response;
}

export function proxy(request: NextRequest): Promise<NextResponse> {
  return withContentSecurityPolicy(request);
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
