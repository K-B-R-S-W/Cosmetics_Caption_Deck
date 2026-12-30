import { afterEach, describe, expect, it, vi } from "vitest";

import {
  isProtectedPagePath,
  shouldHandleSupabaseSession,
  withSupabaseSession,
} from "./proxy";

describe("Supabase Proxy routing", () => {
  it.each(["/editor", "/projects", "/projects/abc"])(
    "protects %s",
    (pathname) => expect(isProtectedPagePath(pathname)).toBe(true),
  );

  it.each([
    "/api/transcribe/executor",
    "/api/future",
    "/_next/static/chunk.js",
    "/_next/image",
    "/favicon.ico",
    "/brand/logo.png",
    "/fonts/inter.woff2",
  ])("does not run the session Proxy for %s", (pathname) => {
    expect(shouldHandleSupabaseSession(pathname)).toBe(false);
  });

  it.each(["/", "/login", "/editor", "/projects/abc"])(
    "runs the session Proxy for %s",
    (pathname) => expect(shouldHandleSupabaseSession(pathname)).toBe(true),
  );
});

// Mock the SDK, not the session helper: exercise cookie/header propagation.
const sdk = vi.hoisted(() => ({ verify: vi.fn(), create: vi.fn() }));
vi.mock("@supabase/ssr", () => ({ createServerClient: sdk.create }));
import { NextRequest, NextResponse } from "next/server";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("session response cache boundary", () => {
  it.each([false, true])(
    "preserves nonce, SDK headers and cookies (refresh=%s)",
    async (refresh) => {
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://offline.invalid");
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "publishable-test");
      sdk.create.mockImplementation((_url, _key, options) => ({
        auth: {
          getClaims: async () => {
            if (refresh)
              options.cookies.setAll(
                [
                  {
                    name: "session-a",
                    value: "refreshed",
                    options: { httpOnly: true },
                  },
                  { name: "session-b", value: "second", options: {} },
                ],
                {
                  "Cache-Control": "public, max-age=999",
                  "X-SDK-Test": "preserved",
                },
              );
            return { data: { claims: { sub: "owner" } }, error: null };
          },
        },
      }));
      const req = new NextRequest("https://offline.invalid/editor");
      const headers = new Headers({ "x-nonce": "nonce-test" });
      const next = vi.fn((_r, passed: Headers) => {
        expect(passed.get("x-nonce")).toBe("nonce-test");
        if (refresh)
          expect(passed.get("cookie")).toContain("session-a=refreshed");
        return NextResponse.next({
          headers: { "Content-Security-Policy": "test-csp" },
        });
      });
      const response = await withSupabaseSession(req, headers, next);
      expect(response.headers.get("cache-control")).toBe(
        "private, no-store, max-age=0",
      );
      expect(response.headers.get("cdn-cache-control")).toBe("no-store");
      expect(response.headers.get("vercel-cdn-cache-control")).toBe("no-store");
      expect(response.headers.get("content-security-policy")).toBe("test-csp");
      if (refresh) {
        expect(response.cookies.get("session-a")?.value).toBe("refreshed");
        expect(response.cookies.get("session-b")?.value).toBe("second");
        expect(response.headers.get("x-sdk-test")).toBe("preserved");
      }
    },
  );
  it.each(["/editor?project=abc", "/login", "/"])(
    "prevents caching on signed-out %s",
    async (pathname) => {
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://offline.invalid");
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "publishable-test");
      sdk.create.mockReturnValue({
        auth: { getClaims: async () => ({ data: null, error: null }) },
      });
      const next = vi.fn(() => NextResponse.next());
      const response = await withSupabaseSession(
        new NextRequest(`https://offline.invalid${pathname}`),
        new Headers(),
        next,
      );
      expect(response.headers.get("cache-control")).toContain("no-store");
      if (pathname.startsWith("/editor")) {
        expect(response.status).toBe(307);
        expect(
          new URL(response.headers.get("location")!).searchParams.get("next"),
        ).toBe(pathname);
        expect(next).not.toHaveBeenCalled();
      } else expect(next).toHaveBeenCalledTimes(1);
    },
  );
  it.each([
    [{ name: "AuthRetryableFetchError", status: 0 }, false],
    [{ name: "AuthApiError", status: 503 }, false],
    [{ name: "AuthApiError", status: 403 }, true],
  ])("asks for the password only when signed out, not when the check gets no answer (%j)", async (error, login) => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://offline.invalid");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "publishable-test");
    sdk.create.mockReturnValue({ auth: { getClaims: async () => ({ data: null, error }) } });
    const next = vi.fn(() => NextResponse.next());
    const response = await withSupabaseSession(new NextRequest("https://offline.invalid/editor"), new Headers(), next);
    expect(response.status).toBe(login ? 307 : 200);
    expect(next).toHaveBeenCalledTimes(login ? 0 : 1);
  });
  it("leaves excluded API paths to their handler without constructing an SDK client", async () => {
    const response = NextResponse.json({ safe: true });
    expect(
      await withSupabaseSession(
        new NextRequest("https://offline.invalid/api/private"),
        new Headers(),
        () => response,
      ),
    ).toBe(response);
    expect(sdk.create).not.toHaveBeenCalled();
  });
});

describe("recovery page classification and referrer policy", () => {
  it.each([
    "/forgot-password",
    "/auth/continue",
    "/auth/confirm",
    "/auth/link-error",
  ])("keeps %s public", (pathname) => {
    expect(isProtectedPagePath(pathname)).toBe(false);
    expect(shouldHandleSupabaseSession(pathname)).toBe(true);
  });
  it("protects only the exact new set-password route", () => {
    expect(isProtectedPagePath("/auth/set-password")).toBe(true);
    expect(isProtectedPagePath("/auth/other")).toBe(false);
  });
  it.each([
    "/forgot-password",
    "/auth/continue",
    "/auth/set-password",
    "/auth/link-error",
    "/auth/confirm",
  ])("preserves safe headers on %s", async (pathname) => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://offline.invalid");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "publishable-test");
    sdk.create.mockReturnValue({
      auth: { getClaims: async () => ({ data: null, error: null }) },
    });
    const next = vi.fn(() => NextResponse.next());
    const response = await withSupabaseSession(
      new NextRequest(`https://offline.invalid${pathname}`),
      new Headers(),
      next,
    );
    expect(response.headers.get("referrer-policy")).toBe(
      pathname === "/auth/confirm" ? "no-referrer" : "same-origin",
    );
    expect(response.headers.get("cache-control")).toBe(
      "private, no-store, max-age=0",
    );
    expect(next).toHaveBeenCalledTimes(
      pathname === "/auth/set-password" ? 0 : 1,
    );
    if (pathname === "/auth/set-password")
      expect(new URL(response.headers.get("location")!).pathname).toBe(
        "/login",
      );
  });
});
