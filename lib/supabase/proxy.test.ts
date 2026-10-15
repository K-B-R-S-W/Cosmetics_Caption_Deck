import { describe, expect, it } from "vitest";

import { isProtectedPagePath, shouldHandleSupabaseSession } from "./proxy";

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
