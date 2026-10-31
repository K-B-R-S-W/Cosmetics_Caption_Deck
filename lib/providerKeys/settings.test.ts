import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";
import { AuthenticationRequiredError } from "../auth/session";
import { createKeyChangeLimiter, createProviderKeyHandlers } from "./settings";
import { ownKeyEnabled, ProviderKeyError } from "./config";
import { parseProviderKey, validateProviderKey } from "./validation";
import type { KeyRepository, KeyStatus } from "./repository";
import { reportServer } from "../monitoring/server";
import { ErrorReporter } from "../monitoring/reporter";
import { beforeSend, transportEvent } from "../monitoring/sentryOptions";
const { afterMock } = vi.hoisted(() => ({ afterMock: vi.fn<typeof import("next/server").after>() }));
vi.mock("next/server", async importOriginal => ({
  ...await importOriginal<typeof import("next/server")>(),
  after: afterMock,
}));
vi.mock("../monitoring/server", () => ({ reportServer: vi.fn(async () => undefined) }));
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
beforeEach(() => {
  afterMock.mockReset();
  afterMock.mockImplementation(() => { throw new Error("after called outside a request scope"); });
});
afterEach(() => { afterMock.mockReset(); vi.restoreAllMocks(); vi.mocked(reportServer).mockReset(); vi.unstubAllEnvs(); vi.useRealTimers(); });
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


describe("provider-key server fault reporting", () => {
  const unavailable = (code: string) => ({ error: "API key settings are unavailable. Try again later.", errorCode: code });
  const changeRequest = (method: "PUT" | "DELETE") => new Request("https://local.invalid/api/settings/provider-key", {
    method, body: method === "PUT" ? JSON.stringify({ key: sentinel }) : undefined,
    headers: { Origin: "https://local.invalid", "Content-Type": "application/json" },
  });
  it.each([
    ["PUT", "KEY_UNAVAILABLE"], ["PUT", "KEY_VALIDATION_UNAVAILABLE"],
    ["DELETE", "KEY_UNAVAILABLE"], ["DELETE", "KEY_VALIDATION_UNAVAILABLE"],
  ] as const)("reports %s %s exactly once with only fixed metadata", async (method, code) => {
    const f = fixture();
    if (method === "PUT") f.validate.mockRejectedValue(new ProviderKeyError(code));
    else vi.mocked(f.repository.remove).mockRejectedValue(new ProviderKeyError(code));
    const response = await createProviderKeyHandlers(f.options)[method](changeRequest(method));
    expect(response.status).toBe(503); expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual(unavailable(code));
    expect(reportServer).toHaveBeenCalledExactlyOnceWith("provider_key_settings", { code, method, stage: "request", status: 503 });
  });
  it.each(["PUT", "DELETE"] as const)("%s schedules after work once and returns while reporting never resolves", async method => {
    vi.useFakeTimers();
    const pending: Array<() => Promise<void>> = [];
    const scheduled = afterMock.mockImplementation(task => {
      if (typeof task !== "function") throw new Error("Expected callback scheduling");
      pending.push(async () => { await task(); });
    });
    vi.mocked(reportServer).mockImplementation(() => new Promise<void>(() => undefined));
    const f = fixture();
    if (method === "PUT") f.validate.mockRejectedValue(new ProviderKeyError("KEY_VALIDATION_UNAVAILABLE"));
    else vi.mocked(f.repository.remove).mockRejectedValue(new ProviderKeyError("KEY_UNAVAILABLE"));
    let response: Response | undefined;
    const task = createProviderKeyHandlers(f.options)[method](changeRequest(method)).then(value => { response = value; });
    await vi.advanceTimersByTimeAsync(0);
    expect(response).toBeInstanceOf(Response);
    await task;
    expect(response!.status).toBe(503); expect(response!.headers.get("cache-control")).toBe("no-store");
    expect(await response!.json()).toEqual(unavailable(method === "PUT" ? "KEY_VALIDATION_UNAVAILABLE" : "KEY_UNAVAILABLE"));
    expect(scheduled).toHaveBeenCalledOnce(); expect(pending).toHaveLength(1);
    expect(reportServer).not.toHaveBeenCalled();
    void pending[0]();
    expect(reportServer).toHaveBeenCalledExactlyOnceWith("provider_key_settings", { code: method === "PUT" ? "KEY_VALIDATION_UNAVAILABLE" : "KEY_UNAVAILABLE", method, stage: "request", status: 503 });
    expect(vi.getTimerCount()).toBe(0);
  });
  it.each(["PUT", "DELETE"] as const)("%s uses the mocked out-of-scope after fallback without waiting for reporting", async method => {
    vi.useFakeTimers();
    const scheduled = afterMock;
    vi.mocked(reportServer).mockImplementation(() => new Promise<void>(() => undefined));
    const f = fixture();
    if (method === "PUT") f.validate.mockRejectedValue(new ProviderKeyError("KEY_VALIDATION_UNAVAILABLE"));
    else vi.mocked(f.repository.remove).mockRejectedValue(new ProviderKeyError("KEY_UNAVAILABLE"));
    let response: Response | undefined;
    const task = createProviderKeyHandlers(f.options)[method](changeRequest(method)).then(value => { response = value; });
    await vi.advanceTimersByTimeAsync(0);
    expect(response).toBeInstanceOf(Response);
    await task;
    expect(response!.status).toBe(503); expect(response!.headers.get("cache-control")).toBe("no-store");
    expect(await response!.json()).toEqual(unavailable(method === "PUT" ? "KEY_VALIDATION_UNAVAILABLE" : "KEY_UNAVAILABLE"));
    expect(scheduled).toHaveBeenCalledOnce();
    expect(scheduled.mock.results[0].type).toBe("throw");
    expect(reportServer).toHaveBeenCalledExactlyOnceWith("provider_key_settings", { code: method === "PUT" ? "KEY_VALIDATION_UNAVAILABLE" : "KEY_UNAVAILABLE", method, stage: "request", status: 503 });
    expect(vi.getTimerCount()).toBe(0);
  });
  it.each(["PUT", "DELETE"] as const)("%s scheduled work swallows reporter rejection", async method => {
    const pending: Array<() => Promise<void>> = [];
    const scheduled = afterMock.mockImplementation(task => {
      if (typeof task !== "function") throw new Error("Expected callback scheduling");
      pending.push(async () => { await task(); });
    });
    vi.mocked(reportServer).mockRejectedValue(new Error("offline scheduled reporter failure"));
    const f = fixture();
    if (method === "PUT") f.validate.mockRejectedValue(new ProviderKeyError("KEY_VALIDATION_UNAVAILABLE"));
    else vi.mocked(f.repository.remove).mockRejectedValue(new ProviderKeyError("KEY_UNAVAILABLE"));
    const response = await createProviderKeyHandlers(f.options)[method](changeRequest(method));
    expect(response.status).toBe(503); expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual(unavailable(method === "PUT" ? "KEY_VALIDATION_UNAVAILABLE" : "KEY_UNAVAILABLE"));
    expect(scheduled).toHaveBeenCalledOnce(); expect(pending).toHaveLength(1);
    expect(reportServer).not.toHaveBeenCalled();
    await expect(pending[0]()).resolves.toBeUndefined();
    expect(reportServer).toHaveBeenCalledOnce();
  });
  it.each(["KEY_INVALID", "KEY_REJECTED"] as const)("never reports user error %s", async code => {
    const f = fixture(); f.validate.mockRejectedValue(new ProviderKeyError(code));
    const response = await createProviderKeyHandlers(f.options).PUT(changeRequest("PUT"));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: code === "KEY_INVALID" ? "Enter a valid API key." : "Your key was rejected, please update it.", errorCode: code });
    expect(reportServer).not.toHaveBeenCalled();
  });
  it.each(["feature off", "invalid origin", "rate limited", "DELETE body", "unauthenticated", "malformed JSON", "wrong content type"] as const)("never reports fixed pre-check response: %s", async kind => {
    const f = fixture(); let request: Request = changeRequest("PUT");
    let options = f.options; let method: "PUT" | "DELETE" = "PUT";
    let status = 400; let body: unknown = { error: "Enter a valid API key.", errorCode: "KEY_INVALID" };
    if (kind === "feature off") { options = { ...options, enabled: () => false }; status = 404; body = { error: "Not available" }; }
    if (kind === "invalid origin") { request = post(JSON.stringify({ key: sentinel }), "https://other.invalid"); body = { error: "Invalid request" }; }
    if (kind === "rate limited") { options = { ...options, allowChange: () => false }; status = 429; body = { error: "Too many key changes. Wait a minute and try again.", errorCode: "KEY_CHANGE_RATE_LIMITED" }; }
    if (kind === "DELETE body") { method = "DELETE"; request = new Request("https://local.invalid/api/settings/provider-key", { method, body: "unexpected", headers: { Origin: "https://local.invalid" } }); body = { error: "Invalid request" }; }
    if (kind === "unauthenticated") { options = { ...options, verify: async () => { throw new AuthenticationRequiredError(); } }; status = 401; body = { error: "Authentication required", errorCode: "AUTH_REQUIRED" }; }
    if (kind === "malformed JSON") request = post('{"key":');
    if (kind === "wrong content type") request.headers.set("Content-Type", "text/plain");
    const response = await createProviderKeyHandlers(options)[method](request);
    expect(response.status).toBe(status); expect(await response.json()).toEqual(body);
    expect(reportServer).not.toHaveBeenCalled();
  });
  it.each(["PUT", "DELETE"] as const)("%s transports no private request or thrown-error data", async method => {
    const markers = ["SENTINEL-BODY-3e-123456", "SENTINEL-GOOG-3e", "SENTINEL-AUTH-3e", "SENTINEL-COOKIE-3e", "SENTINEL-THROWN-3e"];
    const f = fixture();
    const failure = new Error(markers[4]);
    if (method === "PUT") f.validate.mockRejectedValue(failure);
    else vi.mocked(f.repository.remove).mockRejectedValue(failure);
    const request = changeRequest(method);
    request.headers.set("x-goog-api-key", markers[1]); request.headers.set("Authorization", markers[2]); request.headers.set("Cookie", markers[3]);
    const withBody = method === "PUT" ? new Request(request, { body: JSON.stringify({ key: markers[0] }) }) : request;
    const sink = vi.fn(); const reporter = new ErrorReporter("server", sink);
    vi.mocked(reportServer).mockImplementation((source, input) => reporter.report(source, input));
    try {
      const response = await createProviderKeyHandlers(f.options)[method](withBody);
      expect(response.status).toBe(503); expect(await response.json()).toEqual(unavailable("KEY_UNAVAILABLE"));
      expect(reportServer).toHaveBeenCalledExactlyOnceWith("provider_key_settings", { code: "KEY_UNAVAILABLE", method, stage: "request", status: 503 });
      expect(sink).toHaveBeenCalledOnce();
      const event = beforeSend(transportEvent(sink.mock.calls[0][0]));
      expect(event).not.toBeNull();
      expect(event!.extra!.monitoring).toEqual({ code: "KEY_UNAVAILABLE", method, stage: "request", status: 503, category: "runtime_server", cause_class: "other" });
      const serialized = JSON.stringify({ calls: vi.mocked(reportServer).mock.calls, event });
      for (const marker of [...markers, user.id]) expect(serialized).not.toContain(marker);
    } finally { reporter.dispose(); }
  });
  it.each(["PUT", "DELETE"] as const)("%s response survives both throwing and rejecting reporters", async method => {
    for (const mode of ["throw", "reject"] as const) {
      vi.mocked(reportServer).mockReset();
      vi.mocked(reportServer).mockImplementation(() => { if (mode === "throw") throw new Error("offline reporter failure"); return Promise.reject(new Error("offline reporter failure")); });
      const f = fixture();
      if (method === "PUT") f.validate.mockRejectedValue(new ProviderKeyError("KEY_VALIDATION_UNAVAILABLE"));
      else vi.mocked(f.repository.remove).mockRejectedValue(new ProviderKeyError("KEY_UNAVAILABLE"));
      const response = await createProviderKeyHandlers(f.options)[method](changeRequest(method));
      expect(response.status).toBe(503); expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual(unavailable(method === "PUT" ? "KEY_VALIDATION_UNAVAILABLE" : "KEY_UNAVAILABLE"));
      expect(reportServer).toHaveBeenCalledOnce();
    }
  });
  it("reports a GET fault once but not successful changes", async () => {
    const f = fixture(); const handlers = createProviderKeyHandlers(f.options);
    expect((await handlers.PUT(changeRequest("PUT"))).status).toBe(200);
    expect((await handlers.DELETE(changeRequest("DELETE"))).status).toBe(200);
    expect(reportServer).not.toHaveBeenCalled();
    vi.mocked(f.repository.status).mockRejectedValue(new ProviderKeyError("KEY_UNAVAILABLE"));
    const response = await handlers.GET(new Request("https://local.invalid/api/settings/provider-key"));
    expect(response.status).toBe(503); expect(await response.json()).toEqual(unavailable("KEY_UNAVAILABLE"));
    expect(reportServer).toHaveBeenCalledExactlyOnceWith("provider_key_settings", { code: "KEY_UNAVAILABLE", method: "GET", stage: "request", status: 503 });
  });
});

describe("provider-key GET fault coverage", () => {
  it.each(["KEY_UNAVAILABLE", "KEY_VALIDATION_UNAVAILABLE"] as const)("GET reports %s once and preserves the safe response", async code => {
    const f = fixture(); vi.mocked(f.repository.status).mockRejectedValue(new ProviderKeyError(code));
    const response = await createProviderKeyHandlers(f.options).GET(new Request("https://local.invalid/api/settings/provider-key"));
    expect(response.status).toBe(503); expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ error: "API key settings are unavailable. Try again later.", errorCode: code });
    expect(afterMock).toHaveBeenCalledOnce();
    expect(reportServer).toHaveBeenCalledExactlyOnceWith("provider_key_settings", { code, method: "GET", stage: "request", status: 503 });
  });
  it("GET success does not schedule or report", async () => {
    const f = fixture(); const response = await createProviderKeyHandlers(f.options).GET(new Request("https://local.invalid/api/settings/provider-key"));
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ enabled: true, hasKey: false, last4: null, status: null, updatedAt: null });
    expect(afterMock).not.toHaveBeenCalled(); expect(reportServer).not.toHaveBeenCalled();
  });
  it("GET schedules once and returns before a stalled reporter", async () => {
    vi.useFakeTimers();
    const pending: Array<() => unknown> = [];
    afterMock.mockImplementation(task => { if (typeof task !== "function") throw new Error("Expected callback"); pending.push(task); });
    let finishReport!: () => void;
    vi.mocked(reportServer).mockImplementation(() => new Promise<void>(resolve => { finishReport = resolve; }));
    const f = fixture(); vi.mocked(f.repository.status).mockRejectedValue(new ProviderKeyError("KEY_UNAVAILABLE"));
    let response: Response | undefined;
    const task = createProviderKeyHandlers(f.options).GET(new Request("https://local.invalid/api/settings/provider-key")).then(value => { response = value; });
    await vi.advanceTimersByTimeAsync(0); expect(response).toBeInstanceOf(Response); await task;
    expect(response!.status).toBe(503); expect(response!.headers.get("cache-control")).toBe("no-store");
    expect(await response!.json()).toEqual({ error: "API key settings are unavailable. Try again later.", errorCode: "KEY_UNAVAILABLE" });
    expect(afterMock).toHaveBeenCalledOnce(); expect(pending).toHaveLength(1); expect(reportServer).not.toHaveBeenCalled();
    const completion = Promise.resolve(pending[0]());
    expect(reportServer).toHaveBeenCalledOnce(); expect(vi.getTimerCount()).toBe(0);
    finishReport(); await completion;
  });
});
