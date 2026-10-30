import { afterEach, describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";
import { AuthenticationRequiredError } from "../auth/session";
import { createKeyChangeLimiter, createProviderKeyHandlers } from "./settings";
import { ownKeyEnabled, ProviderKeyError } from "./config";
import { parseProviderKey, validateProviderKey } from "./validation";
import type { KeyRepository, KeyStatus } from "./repository";
const master = Buffer.alloc(32, 9).toString("base64");
const sentinel = "offline-provider-key-sentinel-123456";
const user = { id: "account-a" } as User;
const post = (body: string, origin = "https://local.invalid") => new Request("https://local.invalid/api/settings/provider-key", { method: "PUT", body, headers: { Origin: origin, "Content-Type": "application/json" } });
function fixture() {
  let row: KeyStatus | null = null;
  const repository: KeyRepository = { status: vi.fn(async () => row), save: vi.fn(async (_id, value) => { row = { last4: value.last4, status: "active", updated_at: "2026-10-30T00:00:00Z" }; }), remove: vi.fn(async () => { row = null; }) };
  const validate = vi.fn(async () => undefined);
  return { repository, validate, options: { verify: async () => user, enabled: () => true, repository: () => repository, validate, master: () => master, allowChange: () => true } };
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.useRealTimers(); });
describe("gated provider-key settings", () => {
  it("defaults the feature off and only enables the explicit server flag", () => {
    vi.stubEnv("OWN_KEY_ENABLED", ""); expect(ownKeyEnabled()).toBe(false);
    vi.stubEnv("OWN_KEY_ENABLED", "false"); expect(ownKeyEnabled()).toBe(false);
    vi.stubEnv("OWN_KEY_ENABLED", "true"); expect(ownKeyEnabled()).toBe(true);
  });
  it.each(["GET", "PUT", "DELETE"] as const)("flag off makes %s unavailable without accessing configuration or keys", async method => {
    const f = fixture(); const repo = vi.fn();
    const result = await createProviderKeyHandlers({ ...f.options, enabled: () => false, repository: repo })[method](post(JSON.stringify({ key: sentinel })));
    expect(result.status).toBe(404); expect(await result.json()).toEqual({ error: "Not available" }); expect(repo).not.toHaveBeenCalled(); expect(result.headers.get("cache-control")).toBe("no-store");
  });
  it("requires verified auth before parsing or touching storage", async () => {
    const f = fixture(); const request = post(JSON.stringify({ key: sentinel }));
    const result = await createProviderKeyHandlers({ ...f.options, verify: async () => { throw new AuthenticationRequiredError(); } }).PUT(request);
    expect(result.status).toBe(401); expect(request.bodyUsed).toBe(false); expect(f.repository.save).not.toHaveBeenCalled();
  });
  it("encrypts only for the verified account and returns exactly safe status fields", async () => {
    const f = fixture(); const response = await createProviderKeyHandlers(f.options).PUT(post(JSON.stringify({ key: ` ${sentinel} ` })));
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ enabled: true, hasKey: true, last4: "3456", status: "active", updatedAt: "2026-10-30T00:00:00Z" });
    expect(f.repository.save).toHaveBeenCalledOnce(); expect(vi.mocked(f.repository.save).mock.calls[0][0]).toBe("account-a");
    expect(JSON.stringify(vi.mocked(f.repository.save).mock.calls)).not.toContain(sentinel);
  });
  it("never accepts another account identifier from the body", async () => {
    const f = fixture(); const response = await createProviderKeyHandlers(f.options).PUT(post(JSON.stringify({ key: sentinel, userId: "account-b" })));
    expect(response.status).toBe(400); expect(f.repository.save).not.toHaveBeenCalled();
  });
  it("blocks cross-origin changes before reading the key", async () => {
    const f = fixture(); const request = post(JSON.stringify({ key: sentinel }), "https://other.invalid");
    const response = await createProviderKeyHandlers(f.options).PUT(request);
    expect(response.status).toBe(400); expect(request.bodyUsed).toBe(false); expect(f.validate).not.toHaveBeenCalled();
  });
  it.each([
    { name: "malformed JSON", marker: "SENTINEL-MALFORMED-7c1e", body: '{"key":"SENTINEL-MALFORMED-7c1e' },
    { name: "too short", marker: "S-SHORT-7c1e", body: JSON.stringify({ key: "S-SHORT-7c1e" }) },
    { name: "too long", marker: "SENTINEL-LONG-7c1e", body: JSON.stringify({ key: "SENTINEL-LONG-7c1e" + "x".repeat(201) }) },
    { name: "internal whitespace", marker: "SENTINEL-SPACE-7c1e", body: JSON.stringify({ key: "SENTINEL-SPACE-7c1e has-space" }) },
    { name: "internal control", marker: "SENTINEL-CONTROL-7c1e", body: JSON.stringify({ key: "SENTINEL-CONTROL-7c1e\u0001suffix" }) },
    { name: "oversized body", marker: "SENTINEL-OVERSIZE-7c1e", body: "SENTINEL-OVERSIZE-7c1e" + "x".repeat(16385) },
  ])("never echoes malformed or oversized input: $name", async ({ body, marker }) => {
    const logs = [vi.spyOn(console, "error").mockImplementation(() => undefined), vi.spyOn(console, "warn").mockImplementation(() => undefined), vi.spyOn(console, "log").mockImplementation(() => undefined), vi.spyOn(console, "info").mockImplementation(() => undefined), vi.spyOn(console, "debug").mockImplementation(() => undefined)];
    const f = fixture(); const response = await createProviderKeyHandlers(f.options).PUT(post(body));
    const text = await response.text();
    expect(response.status).toBe(400);
    expect(text).not.toContain(body); expect(text).not.toContain(marker);
    expect(Object.keys(JSON.parse(text)).sort()).toEqual(["error", "errorCode"]);
    expect(JSON.parse(text)).toEqual({ error: "Enter a valid API key.", errorCode: "KEY_INVALID" });
    expect(f.repository.save).not.toHaveBeenCalled(); expect(f.validate).not.toHaveBeenCalled();
    for (const log of logs) expect(JSON.stringify(log.mock.calls)).not.toContain(marker);
  });
  it("missing master configuration is unavailable and never validates/stores plaintext", async () => {
    const f = fixture(); const response = await createProviderKeyHandlers({ ...f.options, master: () => "" }).PUT(post(JSON.stringify({ key: sentinel })));
    expect(response.status).toBe(503); expect(await response.text()).not.toContain(sentinel); expect(f.validate).not.toHaveBeenCalled(); expect(f.repository.save).not.toHaveBeenCalled();
  });
  it("removes only the verified account key and returns shared status", async () => {
    const f = fixture(); const handlers = createProviderKeyHandlers(f.options);
    await handlers.PUT(post(JSON.stringify({ key: sentinel })));
    const response = await handlers.DELETE(new Request("https://local.invalid/api/settings/provider-key", { method: "DELETE", headers: { Origin: "https://local.invalid" } }));
    expect(f.repository.remove).toHaveBeenCalledWith("account-a"); expect(await response.json()).toEqual({ enabled: true, hasKey: false, last4: null, status: null, updatedAt: null });
  });
  it("limits changes to five per minute per account with a bounded local limiter", () => {
    let now = 0; const allowed = createKeyChangeLimiter(() => now);
    for (let i = 0; i < 5; i++) expect(allowed("account-a")).toBe(true);
    expect(allowed("account-a")).toBe(false); expect(allowed("account-b")).toBe(true);
    now = 60000; expect(allowed("account-a")).toBe(true);
  });
  it("rate-limit rejection has a clear safe response", async () => {
    const f = fixture(); const response = await createProviderKeyHandlers({ ...f.options, allowChange: () => false }).PUT(post(JSON.stringify({ key: sentinel })));
    expect(response.status).toBe(429); expect(await response.json()).toMatchObject({ errorCode: "KEY_CHANGE_RATE_LIMITED" }); expect(f.validate).not.toHaveBeenCalled();
  });
  it.each(["provider", "storage"] as const)("%s failures never echo raw errors or log the key", async source => {
    const logs = [vi.spyOn(console, "error").mockImplementation(() => undefined), vi.spyOn(console, "warn").mockImplementation(() => undefined), vi.spyOn(console, "log").mockImplementation(() => undefined), vi.spyOn(console, "info").mockImplementation(() => undefined), vi.spyOn(console, "debug").mockImplementation(() => undefined)];
    const marker = `SENTINEL-${source.toUpperCase()}-FAILURE-7c1e`;
    const f = fixture();
    if (source === "provider") f.validate.mockRejectedValue(new Error(marker));
    else vi.mocked(f.repository.save).mockRejectedValue(new Error(marker));
    const response = await createProviderKeyHandlers(f.options).PUT(post(JSON.stringify({ key: marker })));
    const text = await response.text();
    expect(response.status).toBe(503); expect(text).not.toContain(marker);
    expect(Object.keys(JSON.parse(text)).sort()).toEqual(["error", "errorCode"]);
    expect(JSON.parse(text)).toEqual({ error: "API key settings are unavailable. Try again later.", errorCode: "KEY_UNAVAILABLE" });
    for (const log of logs) { expect(JSON.stringify(log.mock.calls)).not.toContain(marker); expect(log).not.toHaveBeenCalled(); }
    if (source === "provider") expect(f.repository.save).not.toHaveBeenCalled();
    else expect(f.repository.save).toHaveBeenCalledOnce();
  });
});
describe("metadata-only key validation", () => {
  function assertSafeFailure(error: unknown, code: "KEY_REJECTED" | "KEY_VALIDATION_UNAVAILABLE") {
    expect(error).toBeInstanceOf(ProviderKeyError);
    if (!(error instanceof ProviderKeyError)) throw new Error("Expected a safe provider-key error");
    expect(error.code).toBe(code); expect(error.message).toBe(code);
    expect(error.message).not.toContain(sentinel); expect(JSON.stringify(error)).not.toContain(sentinel);
    expect(error).not.toHaveProperty("cause");
  }
  async function checkResponse(response: Response, code: "KEY_REJECTED" | "KEY_VALIDATION_UNAVAILABLE") {
    const logs = (["error", "warn", "log", "info", "debug"] as const).map(name => vi.spyOn(console, name).mockImplementation(() => undefined));
    const error: unknown = await validateProviderKey(sentinel, vi.fn().mockResolvedValue(response)).catch(value => value);
    assertSafeFailure(error, code);
    for (const log of logs) expect(log).not.toHaveBeenCalled();
  }
  const invalid = JSON.stringify({ error: { message: sentinel, details: [{ reason: "API_KEY_INVALID" }] } });
  it("validates through a header, never a URL or content-generation request", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response("{}"));
    await validateProviderKey(sentinel, fetcher);
    expect(fetcher).toHaveBeenCalledOnce(); const [url, options] = fetcher.mock.calls[0];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1"); expect(url).not.toContain(sentinel);
    expect(options.headers).toEqual({ "x-goog-api-key": sentinel }); expect(options).not.toHaveProperty("body"); expect(options.redirect).toBe("error");
  });
  it.each([401, 403])("classifies HTTP %s as rejection without provider text", async status => {
    await expect(validateProviderKey(sentinel, vi.fn().mockResolvedValue(new Response(sentinel, { status })))).rejects.toThrow("KEY_REJECTED");
    await checkResponse(new Response(sentinel, { status }), "KEY_REJECTED");
  });
  it.each([400, 402, 429, 500, 503])("treats HTTP %s as unvalidated availability without storing a rejected key", async status => {
    await expect(validateProviderKey(sentinel, vi.fn().mockResolvedValue(new Response(sentinel, { status })))).rejects.toThrow("KEY_VALIDATION_UNAVAILABLE");
    await checkResponse(new Response(sentinel, { status }), "KEY_VALIDATION_UNAVAILABLE");
  });
  it.each([
    { name: "exact invalid-key reason", body: invalid, code: "KEY_REJECTED" as const },
    { name: "other reason", body: JSON.stringify({ error: { message: sentinel, details: [{ reason: "API_KEY_SERVICE_BLOCKED" }] } }), code: "KEY_VALIDATION_UNAVAILABLE" as const },
    { name: "non-JSON", body: sentinel, code: "KEY_VALIDATION_UNAVAILABLE" as const },
    { name: "oversized body even with the invalid-key reason", body: invalid.padEnd(8193, " "), code: "KEY_VALIDATION_UNAVAILABLE" as const },
    { name: "reason outside error.details", body: JSON.stringify({ error: { message: sentinel, reason: "API_KEY_INVALID" } }), code: "KEY_VALIDATION_UNAVAILABLE" as const },
    { name: "malformed details", body: JSON.stringify({ error: { message: sentinel, details: { reason: "API_KEY_INVALID" } } }), code: "KEY_VALIDATION_UNAVAILABLE" as const },
  ])("maps HTTP 400 $name without exposing provider content", async ({ body, code }) => {
    await checkResponse(new Response(body, { status: 400 }), code);
  });
  it("accepts an invalid-key JSON response exactly at the 8192-byte cap", async () => {
    await checkResponse(new Response(invalid.padEnd(8192, " "), { status: 400 }), "KEY_REJECTED");
  });
  it("caps actual streamed bytes regardless of Content-Length and cancels the reader", async () => {
    const cancel = vi.fn(); let read = 0;
    const stream = new ReadableStream<Uint8Array>({ pull(controller) {
      read++;
      controller.enqueue(new TextEncoder().encode(read === 1 ? invalid.padEnd(8192, " ") : " "));
    }, cancel });
    await checkResponse(new Response(stream, { status: 400, headers: { "Content-Length": "1" } }), "KEY_VALIDATION_UNAVAILABLE");
    expect(cancel).toHaveBeenCalledOnce(); expect(stream.locked).toBe(false);
  });
  it.each([new Error(sentinel), new ProviderKeyError("KEY_REJECTED")])("maps a throwing body read to a safe unavailable error (%#)", async failure => {
    const stream = new ReadableStream<Uint8Array>({ pull() { throw failure; } });
    await checkResponse(new Response(stream, { status: 400 }), "KEY_VALIDATION_UNAVAILABLE"); expect(stream.locked).toBe(false);
  });
  it("includes the HTTP 400 body read in the original five-second budget even if cancellation stalls", async () => {
    vi.useFakeTimers();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(ms => {
      const controller = new AbortController(); setTimeout(() => controller.abort(), ms); return controller.signal;
    });
    const cancel = vi.fn(() => new Promise<void>(() => undefined));
    const stream = new ReadableStream<Uint8Array>({ cancel });
    const fetcher = vi.fn(() => new Promise<Response>(resolve => { setTimeout(() => resolve(new Response(stream, { status: 400 })), 4000); }));
    let settled = false;
    const outcome = validateProviderKey(sentinel, fetcher).then(() => { settled = true; }, (error: unknown) => { settled = true; return error; });
    await vi.advanceTimersByTimeAsync(4999); expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1); assertSafeFailure(await outcome, "KEY_VALIDATION_UNAVAILABLE");
    expect(timeout).toHaveBeenCalledExactlyOnceWith(5000); expect(cancel).toHaveBeenCalledOnce(); expect(stream.locked).toBe(false);
  });
  it("keeps network failures unavailable without retaining the original error or key", async () => {
    const error: unknown = await validateProviderKey(sentinel, vi.fn().mockRejectedValue(new Error(sentinel))).catch(value => value);
    assertSafeFailure(error, "KEY_VALIDATION_UNAVAILABLE");
  });
  it.each(["API_KEY_INVALID", "API_KEY_SERVICE_BLOCKED"])("returns only safe route fields for Google reason %s and never saves", async reason => {
    const f = fixture();
    const validate = (key: string) => validateProviderKey(key, vi.fn().mockResolvedValue(Response.json({ error: { message: sentinel, details: [{ reason }] } }, { status: 400 })));
    const response = await createProviderKeyHandlers({ ...f.options, validate }).PUT(post(JSON.stringify({ key: sentinel })));
    expect(response.status).toBe(reason === "API_KEY_INVALID" ? 400 : 503);
    const body = await response.json(); expect(Object.keys(body).sort()).toEqual(["error", "errorCode"]);
    expect(body).toEqual(reason === "API_KEY_INVALID" ? { error: "Your key was rejected, please update it.", errorCode: "KEY_REJECTED" } : { error: "API key settings are unavailable. Try again later.", errorCode: "KEY_VALIDATION_UNAVAILABLE" });
    expect(JSON.stringify(body)).not.toContain(sentinel); expect(f.repository.save).not.toHaveBeenCalled();
  });
  it("checks trim, no whitespace/control, and exact length limits", () => {
    expect(parseProviderKey(` ${"x".repeat(20)} `)).toBe("x".repeat(20)); expect(parseProviderKey("x".repeat(200))).toHaveLength(200);
    expect(() => parseProviderKey("x".repeat(19))).toThrow("KEY_INVALID");
  });
});
