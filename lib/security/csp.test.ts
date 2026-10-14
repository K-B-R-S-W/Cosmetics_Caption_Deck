import { describe, expect, it } from "vitest";

import {
  buildContentSecurityPolicy,
  createCspNonce,
} from "./csp";

const TEST_NONCE = "test-nonce";
const TEST_SUPABASE_URL = "https://captiondeck-test.supabase.co/rest/v1";

function directive(policy: string, name: string): string[] {
  const match = policy
    .split(";")
    .map((value) => value.trim())
    .find((value) => value.startsWith(`${name} `));

  return match ? match.split(/\s+/).slice(1) : [];
}

describe("CaptionDeck CSP", () => {
  it("creates a unique nonce for every request", () => {
    const first = createCspNonce();
    const second = createCspNonce();

    expect(first).not.toBe(second);
    expect(first).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    expect(second).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
  });

  it("builds a strict production policy with scoped media capabilities", () => {
    const policy = buildContentSecurityPolicy({
      nonce: TEST_NONCE,
      nodeEnv: "production",
      vercelEnv: "production",
      supabaseUrl: TEST_SUPABASE_URL,
    });

    expect(directive(policy, "script-src")).toEqual([
      "'self'",
      `'nonce-${TEST_NONCE}'`,
      "'strict-dynamic'",
    ]);
    expect(directive(policy, "style-src")).toEqual([
      "'self'",
      `'nonce-${TEST_NONCE}'`,
    ]);
    expect(directive(policy, "media-src")).toEqual(["'self'", "blob:"]);
    expect(directive(policy, "worker-src")).toEqual(["'self'", "blob:"]);
    expect(directive(policy, "img-src")).toEqual(["'self'", "blob:", "data:"]);
    expect(directive(policy, "font-src")).toEqual(["'self'"]);
    expect(policy).not.toContain("'unsafe-inline'");
    expect(policy).not.toContain("'unsafe-eval'");
    expect(policy).not.toContain("vercel.live");
  });

  it("adds only the Next.js development allowances", () => {
    const policy = buildContentSecurityPolicy({
      nonce: TEST_NONCE,
      nodeEnv: "development",
      supabaseUrl: TEST_SUPABASE_URL,
    });

    expect(directive(policy, "script-src")).toContain("'unsafe-eval'");
    expect(directive(policy, "script-src")).not.toContain("'unsafe-inline'");
    expect(directive(policy, "style-src")).toContain("'unsafe-inline'");
    expect(directive(policy, "style-src")).not.toContain(`'nonce-${TEST_NONCE}'`);
    expect(directive(policy, "connect-src")).toContain("ws:");
    expect(policy).not.toContain("vercel.live");
    expect(policy).not.toContain("upgrade-insecure-requests");
  });

  it("derives HTTPS and WSS Supabase origins without retaining a path", () => {
    const policy = buildContentSecurityPolicy({
      nonce: TEST_NONCE,
      nodeEnv: "production",
      vercelEnv: "production",
      supabaseUrl: TEST_SUPABASE_URL,
    });
    const connectSources = directive(policy, "connect-src");

    expect(connectSources).toContain("https://captiondeck-test.supabase.co");
    expect(connectSources).toContain("wss://captiondeck-test.supabase.co");
    expect(policy).not.toContain("/rest/v1");
  });

  it("omits invalid or non-HTTPS Supabase URLs", () => {
    for (const supabaseUrl of [
      undefined,
      "not-a-url",
      "http://captiondeck-test.supabase.co",
    ]) {
      const policy = buildContentSecurityPolicy({
        nonce: TEST_NONCE,
        nodeEnv: "production",
        vercelEnv: "production",
        supabaseUrl,
      });

      expect(policy).not.toContain("captiondeck-test.supabase.co");
    }
  });

  it("allows the Vercel toolbar only in Preview", () => {
    const preview = buildContentSecurityPolicy({
      nonce: TEST_NONCE,
      nodeEnv: "production",
      vercelEnv: "preview",
      supabaseUrl: TEST_SUPABASE_URL,
    });
    const production = buildContentSecurityPolicy({
      nonce: TEST_NONCE,
      nodeEnv: "production",
      vercelEnv: "production",
      supabaseUrl: TEST_SUPABASE_URL,
    });

    expect(directive(preview, "script-src")).toContain("https://vercel.live");
    expect(directive(preview, "script-src")).not.toContain("'strict-dynamic'");
    expect(directive(preview, "style-src")).toContain("'unsafe-inline'");
    expect(directive(preview, "style-src")).not.toContain(`'nonce-${TEST_NONCE}'`);
    expect(directive(preview, "connect-src")).toEqual(
      expect.arrayContaining(["https://vercel.live", "wss://ws-us3.pusher.com"])
    );
    expect(directive(preview, "frame-src")).toContain("https://vercel.live");
    expect(directive(preview, "font-src")).toContain("https://assets.vercel.com");
    expect(preview).toContain("vercel.live");
    expect(production).not.toContain("vercel.live");
    expect(production).not.toContain("assets.vercel.com");
    expect(production).not.toContain("ws-us3.pusher.com");
  });
});
