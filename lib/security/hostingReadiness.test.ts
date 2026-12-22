import { describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import { productionTestEnvironment } from "../../scripts/test-server-environment.mjs";
import { selectCspHeaderName, CSP_ENFORCED_HEADER, buildContentSecurityPolicy } from "./csp";

vi.mock("@sentry/nextjs/config", () => ({ withSentryConfig: (config: unknown) => config }));
import config from "../../next.config";

const inheritedEnv = (overrides: Partial<NodeJS.ProcessEnv> = {}): NodeJS.ProcessEnv => ({ NODE_ENV: "development", ...overrides });

describe("isolated production hosting checks", () => {
  it("forces enforced CSP and excludes inherited credentials and opt-ins", () => {
    const input = inheritedEnv({ PATH: process.env.PATH, CSP_MODE: "report-only", SENTRY_AUTH_TOKEN: "sentinel", SENTRY_DSN: "sentinel", GEMINI_API_KEY: "sentinel", SUPABASE_SERVICE_ROLE_KEY: "sentinel", NEXT_PUBLIC_SUPABASE_URL: "https://private.invalid", NODE_OPTIONS: "--inspect", RUN_AUTH: "1", VERCEL_ENV: "production" });
    expect(input.NODE_ENV).toBe("development");
    const env = productionTestEnvironment(input);
    expect(env.CSP_MODE).toBe("enforced"); expect(env.NODE_ENV).toBe("production");
    expect(selectCspHeaderName({ nodeEnv: env.NODE_ENV, cspMode: env.CSP_MODE })).toBe(CSP_ENFORCED_HEADER);
    for (const name of ["SENTRY_AUTH_TOKEN", "SENTRY_DSN", "GEMINI_API_KEY", "SUPABASE_SERVICE_ROLE_KEY", "RUN_AUTH", "VERCEL_ENV"]) expect(env).not.toHaveProperty(name);
    expect(JSON.stringify(env)).not.toContain("sentinel"); expect(JSON.stringify(env)).not.toContain("private.invalid"); expect(env.NODE_OPTIONS).not.toContain("--inspect");
    const endpoint = new URL(env.NEXT_PUBLIC_SUPABASE_URL!);
    expect(endpoint.hostname).toBe("127.0.0.1");
    expect(endpoint.protocol).toBe("http:");
    expect(env.NEXT_PUBLIC_SUPABASE_URL).not.toBe(input.NEXT_PUBLIC_SUPABASE_URL);
  });
  it("disables Next env-file loading in the actual child module loader", () => {
    const env = productionTestEnvironment();
    const result = spawnSync(process.execPath, ["-e", "const r=require('@next/env').loadEnvConfig(process.cwd(),false);process.stdout.write(JSON.stringify({files:r.loadedEnvFiles,parsed:r.parsedEnv}));"], { env, encoding: "utf8" });
    expect(result.status).toBe(0); expect(result.stderr).toBe(""); expect(JSON.parse(result.stdout)).toEqual({ files: [], parsed: {} });
  });
  it("applies global security headers to all route classes without duplicating hosted HSTS", async () => {
    const rules = await config.headers!();
    const global = rules.find(rule => rule.source === "/:path*")!;
    expect(global).toBeDefined();
    expect(global.headers).toEqual([
      { key: "X-Content-Type-Options", value: "nosniff" }, { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" }, { key: "X-Frame-Options", value: "DENY" }, { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ]);
    expect(global.headers.some(header => header.key.toLowerCase() === "strict-transport-security")).toBe(false);
  });
  it("keeps APIs/assets/prefetch outside the nonce proxy and records that limitation", () => {
    const source = fs.readFileSync(fileURLToPath(new URL("../../proxy.ts", import.meta.url)), "utf8");
    expect(source).toContain("?!api|_next/static|_next/image|favicon.ico");
    expect(source).toContain('key: "next-router-prefetch"'); expect(source).toContain('key: "purpose", value: "prefetch"');
    const policy = buildContentSecurityPolicy({ nodeEnv: "production", nonce: "local-test" });
    expect(policy).toContain("upgrade-insecure-requests"); expect(policy).not.toContain("'unsafe-eval'"); expect(policy).not.toContain("unsafe-inline");
  });
});
