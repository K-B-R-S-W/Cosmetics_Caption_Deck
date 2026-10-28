import { describe, expect, it } from "vitest";

import { sanitizeRedirectTarget } from "./redirectTarget";

describe("sanitizeRedirectTarget", () => {
  it.each([
    undefined,
    null,
    "",
    "https://evil.example/editor",
    "//evil.example/editor",
    "/\\evil.example/editor",
    "/%5cevil.example/editor",
    "/login",
    "/login?next=/editor",
    "/login/again",
    "/forgot-password",
    "/forgot-password?next=/editor",
    "/auth",
    "/auth/continue?token_hash=synthetic",
    "/auth/confirm",
    "/auth/set-password",
    "/auth/link-error",
    "/auth/other",
    "/%61uth/set-password",
    "/editor%0d%0aLocation:https://evil.example",
    "%not-valid",
  ])("falls back for unsafe target %j", (value) => {
    expect(sanitizeRedirectTarget(value)).toBe("/projects");
  });

  it.each([
    ["/editor", "/editor"],
    ["/editor?project=abc", "/editor?project=abc"],
    ["/projects/abc#captions", "/projects/abc#captions"],
  ])("keeps safe relative target %s", (value, expected) => {
    expect(sanitizeRedirectTarget(value)).toBe(expected);
  });
});
