import { describe, expect, it } from "vitest";

import {
  buildContentSecurityPolicy,
  createCspNonce,
  CSP_ENFORCED_HEADER,
  CSP_REPORT_ONLY_HEADER,
  selectCspHeaderName,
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
      // WebAssembly for the on-device person cut-out; JavaScript eval stays blocked (checked below).
      "'wasm-unsafe-eval'",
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

  it("uses the production policy in Preview apart from the nonce", () => {
    const preview = buildContentSecurityPolicy({
      nonce: "preview-nonce",
      nodeEnv: "production",
      vercelEnv: "preview",
      supabaseUrl: TEST_SUPABASE_URL,
    });
    const production = buildContentSecurityPolicy({
      nonce: "production-nonce",
      nodeEnv: "production",
      vercelEnv: "production",
      supabaseUrl: TEST_SUPABASE_URL,
    });

    const withoutNonce = (policy: string) =>
      policy.replace(/'nonce-[^']+'/g, "'nonce-<nonce>'");

    expect(withoutNonce(preview)).toBe(withoutNonce(production));
    expect(directive(preview, "script-src")).toContain("'strict-dynamic'");
    expect(directive(preview, "style-src")).not.toContain("'unsafe-inline'");

    for (const policy of [preview, production]) {
      expect(policy).not.toContain("vercel.live");
      expect(policy).not.toContain("ws-us3.pusher.com");
      expect(policy).not.toContain("vercel.com");
      expect(policy).not.toContain("assets.vercel.com");
    }
  });

  describe("header mode", () => {
    it("keeps Development report-only", () => {
      expect(
        selectCspHeaderName({
          nodeEnv: "development",
          cspMode: undefined,
        }),
      ).toBe(CSP_REPORT_ONLY_HEADER);
      expect(
        selectCspHeaderName({
          nodeEnv: "development",
          cspMode: "enforced",
        }),
      ).toBe(CSP_REPORT_ONLY_HEADER);
    });

    it.each([
      ["Production", "production"],
      ["Preview", "preview"],
    ])("enforces deployed %s builds by default", (_name, vercelEnv) => {
      expect(
        selectCspHeaderName({
          nodeEnv: "production",
          vercelEnv,
        }),
      ).toBe(CSP_ENFORCED_HEADER);
    });

    it("enforces local next start by default", () => {
      expect(
        selectCspHeaderName({
          nodeEnv: "production",
        }),
      ).toBe(CSP_ENFORCED_HEADER);
    });

    it.each(["production", "preview"])(
      "honors the exact report-only kill switch in %s",
      (vercelEnv) => {
        expect(
          selectCspHeaderName({
            nodeEnv: "production",
            vercelEnv,
            cspMode: "report-only",
          }),
        ).toBe(CSP_REPORT_ONLY_HEADER);
      },
    );

    it.each(["REPORT-ONLY", "report_only", "report-only ", "enforced", ""])(
      "does not disable enforcement for CSP_MODE=%j",
      (cspMode) => {
        expect(
          selectCspHeaderName({
            nodeEnv: "production",
            cspMode,
          }),
        ).toBe(CSP_ENFORCED_HEADER);
      },
    );
  });
});

describe("stored video bucket", () => {
  const origins = ["https://t3.storage.dev", "https://captiondeck.t3.storage.dev"];
  it("is allowed for uploads, downloads and thumbnails only", () => {
    const policy = buildContentSecurityPolicy({ nonce: "n", nodeEnv: "production", storageOrigins: origins });
    expect(directive(policy, "connect-src")).toEqual(expect.arrayContaining(origins));
    expect(directive(policy, "img-src")).toEqual(expect.arrayContaining(origins));
    expect(directive(policy, "media-src")).toEqual(["'self'", "blob:"]);
    expect(directive(policy, "script-src")).not.toEqual(expect.arrayContaining(origins));
  });
  it("adds nothing when storage is not configured", () => {
    const policy = buildContentSecurityPolicy({ nonce: "n", nodeEnv: "production" });
    expect(policy).not.toContain("storage.dev");
  });
});
