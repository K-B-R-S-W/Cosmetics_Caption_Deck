/**
 * Runs against the real bucket. Off by default:
 *   RUN_S3_TESTS=1 npx vitest run lib/storage/s3ObjectStore.integration.test.ts
 * Uses only the `_test/` prefix and removes everything it creates.
 */
import { existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { readStorageConfig } from "./config";
import { createS3ObjectStore } from "./s3ObjectStore";

if (process.env.RUN_S3_TESTS === "1" && existsSync(".env.local")) process.loadEnvFile(".env.local");
const config = process.env.RUN_S3_TESTS === "1" ? readStorageConfig() : null;
const origin = "http://localhost:3000";

describe.skipIf(!config)("real bucket", () => {
  const store = config ? createS3ObjectStore(config) : (null as never);
  const prefix = `_test/${randomUUID()}/`;
  const keys: string[] = [];
  afterAll(async () => { for (const key of keys) await store.remove(key).catch(() => {}); });

  const body = new Uint8Array(300_000).map((_, i) => i % 251);

  it("accepts an upload through a signed link, from an allowed browser origin", async () => {
    const key = `${prefix}video.mp4`; keys.push(key);
    const url = await store.signUpload(key, "video/mp4", body.byteLength, 300);
    const preflight = await fetch(url, { method: "OPTIONS", headers: { Origin: origin, "Access-Control-Request-Method": "PUT", "Access-Control-Request-Headers": "content-type" } });
    expect(preflight.headers.get("access-control-allow-origin")).toBe(origin);
    expect(preflight.headers.get("access-control-allow-methods")).toContain("PUT");
    const put = await fetch(url, { method: "PUT", headers: { "Content-Type": "video/mp4", Origin: origin }, body });
    expect(put.status).toBe(200);
    expect(await store.head(key)).toEqual({ size: body.byteLength, contentType: "video/mp4" });
  });

  it("refuses an upload whose size or type differs from what was signed", async () => {
    const key = `${prefix}tampered.mp4`; keys.push(key);
    const url = await store.signUpload(key, "video/mp4", 10, 300);
    const wrongType = await fetch(url, { method: "PUT", headers: { "Content-Type": "text/html" }, body: new Uint8Array(10) });
    expect(wrongType.status).toBeGreaterThanOrEqual(400);
    const wrongSize = await fetch(url, { method: "PUT", headers: { "Content-Type": "video/mp4" }, body: new Uint8Array(11) });
    expect(wrongSize.status).toBeGreaterThanOrEqual(400);
    expect(await store.head(key)).toBeNull();
  });

  it("serves a signed download with range support and the CORS header", async () => {
    const key = `${prefix}video.mp4`;
    const url = await store.signDownload(key, 300);
    const full = await fetch(url, { headers: { Origin: origin } });
    expect(full.status).toBe(200);
    expect(full.headers.get("access-control-allow-origin")).toBe(origin);
    expect(new Uint8Array(await full.arrayBuffer())).toEqual(body);
    const part = await fetch(url, { headers: { Range: "bytes=10-19" } });
    expect(part.status).toBe(206);
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(body.slice(10, 20));
  });

  it("does not answer other origins with a CORS allowance", async () => {
    const url = await store.signDownload(`${prefix}video.mp4`, 300);
    const res = await fetch(url, { headers: { Origin: "https://evil.example" } });
    expect(res.headers.get("access-control-allow-origin")).not.toBe("https://evil.example");
  });

  it("copies, lists and removes", async () => {
    const from = `${prefix}video.mp4`, to = `${prefix}copy with space.mp4`; keys.push(to);
    await store.copy(from, to);
    expect((await store.head(to))?.size).toBe(body.byteLength);
    expect((await store.list(prefix)).map((o) => o.key).sort()).toEqual([to, from].sort());
    await store.remove(to);
    expect(await store.head(to)).toBeNull();
    expect(await store.head(`${prefix}never-existed.mp4`)).toBeNull();
  });

  it("rejects an expired link", async () => {
    const url = await store.signDownload(`${prefix}video.mp4`, 1);
    await new Promise((r) => setTimeout(r, 2500));
    expect((await fetch(url)).status).toBeGreaterThanOrEqual(400);
  });

  it("leaves nothing behind", async () => {
    for (const key of keys) await store.remove(key);
    expect(await store.list(prefix)).toEqual([]);
  });
});
