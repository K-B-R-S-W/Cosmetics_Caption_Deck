import { afterEach, describe, expect, it, vi } from "vitest";
import { CAUSE_CLASSES, CATEGORIES, MONTHLY_BUDGET, SOURCE_CATEGORY, SERVER_WINDOW_MS, type ErrorSource } from "./config";
import { causeClass, sanitizeEvent, scrubTransport, type SafeEvent } from "./schema";
import { ErrorReporter, fingerprint } from "./reporter";
import { beforeSend, ERROR_ONLY_OPTIONS, transportEvent } from "./sentryOptions";
import { ExportError, safeExportError } from "../export/exportErrors";
import { sentryConnectSources, buildContentSecurityPolicy } from "../security/csp";

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });
describe("monitoring privacy and categories", () => {
  it.each([
    ["elapsed", 0, "lt_1000ms"], ["elapsed", 1000, "lt_10000ms"], ["elapsed", 10000, "lt_60000ms"], ["elapsed", 60000, "lt_240000ms"], ["elapsed", 240000, "gte_240000ms"],
    ["verifyMs", 0, "lt_1000ms"], ["verifyMs", 1000, "lt_5000ms"], ["verifyMs", 5000, "lt_15000ms"], ["verifyMs", 15000, "lt_60000ms"], ["verifyMs", 60000, "lt_125000ms"], ["verifyMs", 125000, "gte_125000ms"],
    ["outputSize", 0, "lt_1048576bytes"], ["outputSize", 1048576, "lt_16777216bytes"], ["outputSize", 16777216, "lt_134217728bytes"], ["outputSize", 134217728, "lt_536870912bytes"], ["outputSize", 536870912, "gte_536870912bytes"],
  ] as const)("round trips %s=%s as %s without changing any event field", (field, value, label) => {
    const event = sanitizeEvent("export", { code: "EXPORT_FAILED", [field]: value });
    expect(event[field]).toBe(label);
    expect(scrubTransport(event)).toEqual(event);
  });
  it.each(["elapsed", "verifyMs", "outputSize"] as const)("drops an unknown %s bucket label", field => {
    const event = sanitizeEvent("export", { code: "EXPORT_FAILED" });
    const scrubbed = scrubTransport({ ...event, [field]: "gte_PRIVATE_UNKNOWN" });
    expect(scrubbed).toEqual(event);
    expect(scrubbed).not.toHaveProperty(field);
  });
  const expected = {
    export: "export", reservation_shared: "transcription_shared", reservation_own: "transcription_own", provider_shared: "transcription_shared", provider_own: "transcription_own",
    client_exception: "runtime_client", client_rejection: "runtime_client", error_boundary: "runtime_client", server_exception: "runtime_server", executor_setup: "runtime_server", request_limit: "runtime_server", provider_key_settings: "runtime_server",
    cleanup_failure: "ops", overdue_purge: "ops", capacity: "ops", recovery: "ops", unknown: "other",
  };
  it("has exactly the owner-approved categories and a 5000-event budget", () => {
    expect(SOURCE_CATEGORY).toEqual(expected);
    expect(CATEGORIES).toEqual(["export", "transcription_shared", "transcription_own", "runtime_client", "runtime_server", "ops", "other"]);
    expect(MONTHLY_BUDGET).toEqual({ export: 1200, transcription_shared: 1000, transcription_own: 600, runtime_client: 700, runtime_server: 600, ops: 300, reserve: 600 });
    expect(Object.values(MONTHLY_BUDGET).reduce((a,b) => a+b, 0)).toBe(5000);
  });
  it.each(Object.keys(expected) as ErrorSource[])("maps %s centrally and rejects a category override", source => {
    expect(sanitizeEvent(source, { code: "RUNTIME_ERROR", category: "private category" }).category).toBe(expected[source]);
  });
  const sentinels = ["AIza" + "Z".repeat(35), "SECRET_CAPTION_SENTINEL", "PRIVATE_TITLE_SENTINEL", "https://private.invalid/object?token=SECRET_SIGNED_SENTINEL", "private@example.invalid", "192.0.2.101"];
  it.each(Object.keys(expected) as ErrorSource[])("never leaks sentinels through %s including SDK-injected fields", source => {
    const input = Object.fromEntries(["code", "stage", "category", "release", "environment", "correlationId", "browser", "resolution", "quality", "elapsed", "verifyMs", "outputSize", "status", "method", "providerStatus", "providerAttempts", "model", "key_mode", "repeatCount", "cause_class", "message", "stack", "url", "email", "ip", "caption", "title", "account", "unknown"].map(key => [key, sentinels.join(" ")]));
    const safe = sanitizeEvent(source, input);
    const event = beforeSend({ ...transportEvent(safe), request: { url: sentinels[3] }, user: { email: sentinels[4], ip_address: sentinels[5] }, breadcrumbs: [{ message: sentinels[1] }], exception: { values: [{ value: sentinels[0] }] }, contexts: { private: { title: sentinels[2] } } });
    expect(event).not.toBeNull();
    expect(event!.tags!.category).toBe(expected[source]);
    for (const sentinel of sentinels) expect(JSON.stringify(event)).not.toContain(sentinel);
    expect(Object.keys(event!).sort()).toEqual(["extra", "fingerprint", "level", "message", "tags", "type"]);
    expect(event!.type).toBeUndefined();
    expect(Object.keys(safe).sort()).toEqual(["category", "cause_class", "code", "stage"]);
  });
  it.each(CAUSE_CLASSES)("only preserves the allowlisted cause class %s", name => {
    const error = Object.assign(new Error("secret message"), { name });
    expect(causeClass(error)).toBe(name);
    expect(sanitizeEvent("export", { cause_class: causeClass(error) }).cause_class).toBe(name);
  });
  it("rejects unknown and throwing error names and never attaches the original cause", () => {
    expect(causeClass({ name: "private name" })).toBe("other");
    expect(causeClass({ get name() { throw new Error("private"); } })).toBe("other");
    const error = new RangeError("Array buffer allocation failed: private");
    const safe = safeExportError(error);
    expect(safe.code).toBe("OUT_OF_MEMORY"); expect(safe.cause_class).toBe("RangeError"); expect(safe.cause).toBeUndefined();
    expect(JSON.stringify(safe)).not.toContain("private");
    expect(safeExportError(new ExportError("VERIFICATION_TIMEOUT")).code).toBe("VERIFICATION_TIMEOUT");
  });
  it.each(["shared", "own"])("preserves only safe numeric provider diagnostics for %s", key_mode => {
    const event = sanitizeEvent(key_mode === "own" ? "provider_own" : "provider_shared", { code: "PROVIDER_FAILED", stage: "gemini", key_mode, providerAttempts: 3, providerStatus: 429, model: "gemini-3.1-pro-preview", elapsed: 61111, verifyMs: 15111, outputSize: 18000000, secret: "hidden" });
    expect(event).toEqual({ code: "PROVIDER_FAILED", stage: "gemini", category: `transcription_${key_mode}`, key_mode, cause_class: "other", providerAttempts: 3, providerStatus: 429, model: "gemini-3.1-pro-preview", elapsed: "lt_240000ms", verifyMs: "lt_60000ms", outputSize: "lt_134217728bytes" });
    expect(beforeSend(transportEvent(event))!.extra!.monitoring).toEqual(event);
  });
  it("drops unbudgeted SDK captures and all automatic breadcrumbs", () => {
    expect(beforeSend({ message: "raw private exception" })).toBeNull();
    expect(ERROR_ONLY_OPTIONS.beforeBreadcrumb()).toBeNull();
    expect(ERROR_ONLY_OPTIONS).toMatchObject({ sendDefaultPii: false, defaultIntegrations: false, integrations: [], tracesSampleRate: 0, profilesSampleRate: 0, replaysSessionSampleRate: 0, replaysOnErrorSampleRate: 0, enableLogs: false, enableMetrics: false, autoSessionTracking: false, sendClientReports: false, maxBreadcrumbs: 0 });
  });
  it("allows only the exact trusted HTTPS ingest origin in CSP", () => {
    const origin = ["https:/", "o123.ingest.de.sentry.io"].join("/");
    expect(sentryConnectSources(origin + "/1")).toEqual([origin]);
    expect(buildContentSecurityPolicy({ nonce: "test", nodeEnv: "production", sentryDsn: origin + "/1" })).toContain(`connect-src 'self' ${origin};`);
    for (const bad of ["http://o123.ingest.de.sentry.io/1", "https://evil.invalid/1", "https://o123.ingest.de.sentry.io.evil.invalid/1", origin + ":444/1", "invalid"]) expect(sentryConnectSources(bad)).toEqual([]);
  });
});

describe("bounded error volume", () => {
  it("sends the first fingerprint and only one repeat summary per page window", async () => {
    const sink = vi.fn(); const reporter = new ErrorReporter("client", sink);
    const input = { code: "EXPORT_FAILED", stage: "Encoding" };
    await reporter.report("export", input);
    for (let i = 0; i < 20; i++) await reporter.report("export", input);
    expect(sink).toHaveBeenCalledTimes(1);
    await reporter.flush(); await reporter.flush();
    expect(sink).toHaveBeenCalledTimes(2);
    expect(sink.mock.calls[1][0].repeatCount).toBe(20);
    expect(fingerprint(sink.mock.calls[0][0])).toEqual(["EXPORT_FAILED", "Encoding", "export", "none"]);
    reporter.dispose();
  });
  it("caps each client category at five including summaries", async () => {
    const sink = vi.fn(); const reporter = new ErrorReporter("client", sink);
    for (const stage of ["Preparing", "Encoding", "Finalizing", "Verifying", "Done", "other"]) {
      await reporter.report("export", { code: "EXPORT_FAILED", stage }); await reporter.report("export", { code: "EXPORT_FAILED", stage });
    }
    await reporter.flush();
    expect(sink).toHaveBeenCalledTimes(5);
    await reporter.report("client_exception", { code: "RUNTIME_ERROR" });
    expect(sink).toHaveBeenCalledTimes(6); reporter.dispose();
  });
  it("groups key modes independently", async () => {
    const sink = vi.fn(); const reporter = new ErrorReporter("server", sink);
    for (const key_mode of ["shared", "own"] as const) await reporter.report(key_mode === "own" ? "provider_own" : "provider_shared", { code: "PROVIDER_FAILED", stage: "gemini", key_mode });
    expect(sink).toHaveBeenCalledTimes(2); expect(sink.mock.calls.map(c => c[0].key_mode)).toEqual(["shared", "own"]); reporter.dispose();
  });
  it("closes a ten-minute server window with one summary then permits a new first event", async () => {
    let now = Date.UTC(2026, 9, 1); const sink = vi.fn(); const reporter = new ErrorReporter("server", sink, () => now);
    const input = { code: "PROVIDER_FAILED", stage: "gemini", key_mode: "shared" };
    await reporter.report("provider_shared", input); await reporter.report("provider_shared", input);
    now += SERVER_WINDOW_MS - 1; await reporter.report("provider_shared", input); expect(sink).toHaveBeenCalledTimes(1);
    now++; await reporter.report("provider_shared", input);
    expect(sink).toHaveBeenCalledTimes(3); expect(sink.mock.calls[1][0].repeatCount).toBe(2); expect(sink.mock.calls[2][0].repeatCount).toBeUndefined(); reporter.dispose();
  });
  it("enforces the server per-category hourly cap even for first codes and summaries", async () => {
    let now = Date.UTC(2026, 9, 1); const sink = vi.fn(); const reporter = new ErrorReporter("server", sink, () => now);
    for (let i = 0; i < 25; i++) { await reporter.report("executor_setup", { code: "RUNTIME_ERROR", stage: "runtime" }); await reporter.flush(); }
    expect(sink).toHaveBeenCalledTimes(15);
    now += 3_600_000; await reporter.report("executor_setup", { code: "EXECUTOR_UNAVAILABLE" }); expect(sink).toHaveBeenCalledTimes(16); reporter.dispose();
  });
  it("after budget exhaustion sends only new codes and repeat summaries, counting overflow in reserve", async () => {
    let now = Date.UTC(2026, 9, 1); const sink = vi.fn(); const reporter = new ErrorReporter("server", sink, () => now, { ...MONTHLY_BUDGET, export: 1 });
    await reporter.report("export", { code: "EXPORT_FAILED", stage: "Encoding" });
    await reporter.report("export", { code: "EXPORT_FAILED", stage: "Preparing" });
    expect(sink).toHaveBeenCalledTimes(1);
    await reporter.report("export", { code: "OUT_OF_MEMORY", stage: "Encoding" }); expect(sink).toHaveBeenCalledTimes(2);
    await reporter.report("export", { code: "EXPORT_FAILED", stage: "Encoding" }); await reporter.flush();
    expect(sink).toHaveBeenCalledTimes(3); expect(sink.mock.calls[2][0].repeatCount).toBe(1);
    now = Date.UTC(2026, 10, 1); await reporter.report("export", { code: "EXPORT_FAILED", stage: "Encoding" }); expect(sink).toHaveBeenCalledTimes(4); reporter.dispose();
  });
  it("bounds the server map at 500 entries", async () => {
    const reporter = new ErrorReporter("server", () => undefined);
    for (const source of Object.keys(SOURCE_CATEGORY) as ErrorSource[]) for (const code of ["RUNTIME_ERROR", "EXPORT_FAILED", "PROVIDER_FAILED", "OTHER_ERROR", "OUT_OF_MEMORY", "VERIFICATION_FAILED", "CLEANUP_FAILED", "RESERVATION_FAILED"]) for (const stage of ["Preparing", "Encoding", "Finalizing", "Verifying", "Done", "runtime", "ops", "other", "gemini"]) await reporter.report(source, { code, stage });
    expect((reporter as unknown as { entries: Map<string, unknown> }).entries.size).toBe(500); reporter.dispose();
  });
  it("a sink rejection is silent and does not recurse", async () => {
    const sink = vi.fn().mockRejectedValue(new Error("private sink failure")); const reporter = new ErrorReporter("client", sink);
    await expect(reporter.report("export", { code: "EXPORT_FAILED" })).resolves.toBeUndefined(); expect(sink).toHaveBeenCalledOnce(); reporter.dispose();
  });
  it("a hung sink cannot delay the application beyond the short reporting deadline", async () => {
    vi.useFakeTimers(); const sink = vi.fn(() => new Promise<void>(() => {})); const reporter = new ErrorReporter("client", sink);
    let settled = false; const task = reporter.report("export", {}).then(() => { settled = true; });
    await vi.advanceTimersByTimeAsync(1499); expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1); await task; expect(settled).toBe(true); expect(vi.getTimerCount()).toBe(0); reporter.dispose();
  });
  it("the server timer emits a summary at the deadline and cleans itself", async () => {
    vi.useFakeTimers(); const events: SafeEvent[] = []; const reporter = new ErrorReporter("server", event => { events.push(event); });
    await reporter.report("provider_shared", { code: "PROVIDER_FAILED" }); await reporter.report("provider_shared", { code: "PROVIDER_FAILED" });
    await vi.advanceTimersByTimeAsync(SERVER_WINDOW_MS); expect(events).toHaveLength(2); expect(events[1].repeatCount).toBe(1); expect(vi.getTimerCount()).toBe(0); reporter.dispose();
  });
});


describe("provider-key monitoring schema", () => {
  it.each(["KEY_UNAVAILABLE", "KEY_VALIDATION_UNAVAILABLE"])("preserves fault %s through both sanitizers", code => {
    for (const method of ["GET", "PUT", "DELETE"] as const) {
      const event = sanitizeEvent("provider_key_settings", { code, method, stage: "request", status: 503 });
      expect(event).toEqual({ code, method, stage: "request", status: 503, category: "runtime_server", cause_class: "other" });
      expect(scrubTransport(event)).toEqual(event);
    }
  });
  it.each(["KEY_INVALID", "KEY_REJECTED", "KEY_CHANGE_RATE_LIMITED", "FEATURE_OFF", "INVALID_ORIGIN"])("does not allowlist user or pre-check code %s", code => {
    expect(sanitizeEvent("provider_key_settings", { code }).code).toBe("OTHER_ERROR");
  });
  it.each(["PATCH", "POST", "SENTINEL-METHOD-3e"])("drops non-allowlisted method %s", method => {
    const event = sanitizeEvent("provider_key_settings", { method });
    expect(event).not.toHaveProperty("method"); expect(scrubTransport({ ...event, method })).not.toHaveProperty("method");
  });
  it.each([99, 600, 503.5, "503", NaN, Infinity])("drops invalid numeric HTTP status %s", status => {
    const event = sanitizeEvent("provider_key_settings", { status });
    expect(event).not.toHaveProperty("status"); expect(scrubTransport({ ...event, status })).not.toHaveProperty("status");
  });
});

describe("shared-provider telemetry codes", () => {
  it.each(["SHARED_KEY_REJECTED", "SHARED_KEY_CREDITS_OR_QUOTA", "SHARED_MODEL_UNAVAILABLE", "SHARED_PROVIDER_UNAVAILABLE"])("preserves %s through the transport scrubber", code => {
    const event = sanitizeEvent("provider_shared", { code, key_mode: "shared", providerStatus: 503 });
    expect(event).toEqual({ code, key_mode: "shared", providerStatus: 503, category: "transcription_shared", stage: "other", cause_class: "other" });
    expect(scrubTransport(event)).toEqual(event);
  });
});
