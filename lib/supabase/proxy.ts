import { createServerClient } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";

import { isAuthOutage } from "@/lib/auth/authOutage";
import { sanitizeRedirectTarget } from "@/lib/auth/redirectTarget";
import { getPublicSupabaseConfig } from "./config";

export type ProxyContinuation = (
  request: NextRequest,
  requestHeaders: Headers,
) => NextResponse | Promise<NextResponse>;

type PendingCookie = Parameters<NextResponse["cookies"]["set"]>;

export function isProtectedPagePath(pathname: string): boolean {
  return (
    pathname === "/editor" ||
    pathname === "/auth/set-password" ||
    pathname.startsWith("/projects/") ||
    pathname === "/projects"
  );
}

export function shouldHandleSupabaseSession(pathname: string): boolean {
  if (pathname === "/api/transcribe/executor") return false;
  if (pathname.startsWith("/api/")) return false;
  if (pathname.startsWith("/_next/")) return false;
  if (pathname === "/favicon.ico" || /\.[^/]+$/.test(pathname)) return false;
  return true;
}

function pathnameNeedsAuthReferrerProtection(pathname: string): boolean {
  return (
    pathname === "/forgot-password" ||
    pathname === "/auth" ||
    pathname.startsWith("/auth/")
  );
}

export async function withSupabaseSession(
  request: NextRequest,
  requestHeaders: Headers,
  next: ProxyContinuation,
): Promise<NextResponse> {
  if (!shouldHandleSupabaseSession(request.nextUrl.pathname)) {
    return next(request, requestHeaders);
  }

  const { url, publishableKey } = getPublicSupabaseConfig();
  const pendingCookies: PendingCookie[] = [];
  const cacheHeaders = new Headers();
  const supabase = createServerClient(url, publishableKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet, headers) {
        for (const { name, value, options } of cookiesToSet) {
          request.cookies.set(name, value);
          pendingCookies.push([name, value, options]);
        }
        requestHeaders.set("cookie", request.cookies.toString());
        for (const [name, value] of Object.entries(headers)) {
          cacheHeaders.set(name, value);
        }
      },
    },
  });

  const { data, error } = await supabase.auth.getClaims();
  let response: NextResponse;

  if (error || !data?.claims?.sub) {
    // When the sign-in service does not answer nobody has been signed out: the page, which checks
    // for itself before showing anything, tries again instead of asking for the password.
    if (!isAuthOutage(error) && isProtectedPagePath(request.nextUrl.pathname)) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = "/login";
      loginUrl.search = "";
      const target = sanitizeRedirectTarget(
        `${request.nextUrl.pathname}${request.nextUrl.search}`,
      );
      loginUrl.searchParams.set("next", target);
      response = NextResponse.redirect(loginUrl);
    } else {
      response = await next(request, requestHeaders);
    }
  } else {
    response = await next(request, requestHeaders);
  }

  for (const cookie of pendingCookies) response.cookies.set(...cookie);
  cacheHeaders.forEach((value, name) => response.headers.set(name, value));
  // Apply after SDK headers: refresh and no-refresh responses must never enter
  // a shared or browser HTTP cache. Keep unrelated SDK headers and cookies.
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  response.headers.set("CDN-Cache-Control", "no-store");
  response.headers.set("Vercel-CDN-Cache-Control", "no-store");
  if (pathnameNeedsAuthReferrerProtection(request.nextUrl.pathname)) {
    const formPages = [
      "/forgot-password",
      "/auth/continue",
      "/auth/set-password",
      "/auth/link-error",
    ];
    response.headers.set(
      "Referrer-Policy",
      formPages.includes(request.nextUrl.pathname)
        ? "same-origin"
        : "no-referrer",
    );
  }
  return response;
}
