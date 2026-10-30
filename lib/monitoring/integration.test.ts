import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTerminalReporter } from "./server";
import { withProviderRetry } from "../transcription/providerRetry";
import { ErrorReporter } from "./reporter";
import { installClientReporting } from "./client";
import { beforeSend, transportEvent } from "./sentryOptions";
import { createFinalizePost } from "../../app/api/transcription/jobs/[jobId]/finalize/route";
import { createRetryPost } from "../../app/api/transcription/jobs/[jobId]/retry/route";
import type { User } from "@supabase/supabase-js";
const { afterMock, terminalMock } = vi.hoisted(() => ({
  afterMock: vi.fn<typeof import("next/server").after>(),
  terminalMock: vi.fn<typeof import("./server").reportTerminalJob>(),
}));
vi.mock("next/server", async importOriginal => ({ ...await importOriginal<typeof import("next/server")>(), after: afterMock }));
vi.mock("./server", async importOriginal => ({ ...await importOriginal<typeof import("./server")>(), reportTerminalJob: terminalMock }));
beforeEach(() => {
  vi.useFakeTimers();
  afterMock.mockReset(); afterMock.mockImplementation(() => { throw new Error("Outside request scope"); });
  terminalMock.mockReset();
});

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); afterMock.mockReset(); terminalMock.mockReset(); });
describe("terminal provider reporting", () => {
  it.each(["shared", "own"] as const)("three provider attempts create exactly one terminal event in %s mode", async keyMode => {
    const sink = vi.fn(); const reporter = new ErrorReporter("server", sink); const report = createTerminalReporter((source, input) => reporter.report(source, input));
    const operation = vi.fn().mockRejectedValue({ status: 503, message: "private provider body" });
    let attempts = 0;
    try {
      await withProviderRetry({ run: operation, model: "gemini-3.1-pro-preview", deadline: 235000, now: () => 0, signal: new AbortController().signal, sleep: async () => undefined, onAttempt: n => { attempts = n; } });
    } catch {
      await report("opaque-job", { errorCode: "PROVIDER_FAILED", stage: "gemini", providerStatus: 503, providerAttempts: attempts }, keyMode);
      await report("opaque-job", { errorCode: "PROVIDER_FAILED", stage: "gemini", providerAttempts: attempts }, keyMode);
    }
    expect(operation).toHaveBeenCalledTimes(3); expect(attempts).toBe(3);
    await vi.advanceTimersByTimeAsync(0);
    if (keyMode === "own") { expect(sink).not.toHaveBeenCalled(); expect(afterMock).not.toHaveBeenCalled(); }
    else {
      expect(sink).toHaveBeenCalledOnce();
      expect(sink.mock.calls[0][0]).toEqual({ code: "SHARED_PROVIDER_UNAVAILABLE", category: "transcription_shared", key_mode: "shared", providerStatus: 503, stage: "other", cause_class: "other" });
    }
    expect(JSON.stringify(sink.mock.calls)).not.toContain("opaque-job"); expect(JSON.stringify(sink.mock.calls)).not.toContain("private provider body"); reporter.dispose();
  });
  it("successful jobs never report a failure", async () => {
    const sink = vi.fn(); await createTerminalReporter(sink)("job", { status: "complete" }); expect(sink).not.toHaveBeenCalled();
  });
  it("client exception handlers install and remove the identical callbacks", () => {
    const target = new EventTarget(); const add = vi.spyOn(target, "addEventListener"); const remove = vi.spyOn(target, "removeEventListener"); vi.stubGlobal("window", target);
    const dispose = installClientReporting();
    expect(add.mock.calls.map(([name]) => name)).toEqual(["error", "unhandledrejection", "pagehide"]);
    dispose();
    for (const [name, listener] of add.mock.calls) expect(remove.mock.calls.some(([type, callback]) => type === name && callback === listener)).toBe(true);
  });
});

describe("shared terminal fault classification and isolation", () => {
  it.each([
    [401, "SHARED_KEY_REJECTED"], [403, "SHARED_KEY_REJECTED"],
    [402, "SHARED_KEY_CREDITS_OR_QUOTA"], [429, "SHARED_KEY_CREDITS_OR_QUOTA"],
    [404, "SHARED_MODEL_UNAVAILABLE"], [500, "SHARED_PROVIDER_UNAVAILABLE"],
    [503, "SHARED_PROVIDER_UNAVAILABLE"], [599, "SHARED_PROVIDER_UNAVAILABLE"],
  ] as const)("HTTP %s reports %s once per window and counts repeats", async (providerStatus, code) => {
    const sink = vi.fn(); const reporter = new ErrorReporter("server", sink, () => 0);
    const report = createTerminalReporter((source, input) => reporter.report(source, input));
    try {
      await report("job-a", { errorCode: "PROVIDER_FAILED", providerStatus, stage: "gemini", model: "private-model" });
      await report("job-b", { errorCode: "PROVIDER_FAILED", providerStatus, stage: "retry" });
      await vi.advanceTimersByTimeAsync(0);
      expect(sink).toHaveBeenCalledOnce();
      expect(sink.mock.calls[0][0]).toEqual({ code, providerStatus, key_mode: "shared", category: "transcription_shared", stage: "other", cause_class: "other" });
      await reporter.flush();
      expect(sink).toHaveBeenCalledTimes(2);
      expect(sink.mock.calls[1][0]).toEqual({ ...sink.mock.calls[0][0], repeatCount: 1 });
    } finally { reporter.dispose(); }
  });
  it("groups different statuses and route stages by fixed code within the existing cap", async () => {
    const sink = vi.fn(); const reporter = new ErrorReporter("server", sink, () => 0);
    const report = createTerminalReporter((source, input) => reporter.report(source, input));
    try {
      for (const [i, providerStatus] of [401, 403, 402, 429, 404, 500, 503].entries()) {
        await report("job-" + i, { errorCode: "PROVIDER_FAILED", providerStatus, stage: i % 2 ? "finalize" : "retry" });
      }
      await vi.advanceTimersByTimeAsync(0);
      expect(sink).toHaveBeenCalledTimes(4);
      expect(sink.mock.calls.map(([event]) => event.code)).toEqual(["SHARED_KEY_REJECTED", "SHARED_KEY_CREDITS_OR_QUOTA", "SHARED_MODEL_UNAVAILABLE", "SHARED_PROVIDER_UNAVAILABLE"]);
    } finally { reporter.dispose(); }
  });
  it.each([401, 402, 403, 404, 429, 500, 503])("never schedules or reports own-key HTTP %s faults", async providerStatus => {
    const report = vi.fn(); await createTerminalReporter(report)("own-job", { errorCode: "PROVIDER_FAILED", providerStatus }, "own");
    await vi.advanceTimersByTimeAsync(0); expect(report).not.toHaveBeenCalled(); expect(afterMock).not.toHaveBeenCalled();
  });
  it("drops sentinels from headers, bodies, thrown messages and identifiers before transport", async () => {
    const markers = ["SENTINEL-RUN4-KEY", "SENTINEL-RUN4-BODY", "SENTINEL-RUN4-ERROR", "SENTINEL-RUN4-AUTH", "SENTINEL-RUN4-COOKIE", "SENTINEL-RUN4-ACCOUNT"];
    const sink = vi.fn(); const reporter = new ErrorReporter("server", sink, () => 0);
    const report = createTerminalReporter((source, input) => reporter.report(source, input));
    try {
      await report(markers[5], { errorCode: "PROVIDER_FAILED", upstreamStatus: 429, headers: { "x-goog-api-key": markers[0], Authorization: markers[3], Cookie: markers[4] }, body: markers[1], error: new Error(markers[2]), message: markers[2], userId: markers[5], correlationId: markers[5] });
      await vi.advanceTimersByTimeAsync(0); expect(sink).toHaveBeenCalledOnce();
      const event = beforeSend(transportEvent(sink.mock.calls[0][0]));
      expect(event).not.toBeNull();
      expect(event!.extra!.monitoring).toEqual({ code: "SHARED_KEY_CREDITS_OR_QUOTA", providerStatus: 429, key_mode: "shared", category: "transcription_shared", stage: "other", cause_class: "other" });
      for (const marker of markers) expect(JSON.stringify(event)).not.toContain(marker);
    } finally { reporter.dispose(); }
  });
  it("schedules one callback without retaining a mutable job body", async () => {
    const callbacks: Array<() => unknown> = [];
    afterMock.mockImplementation(task => { if (typeof task !== "function") throw new Error("Expected callback"); callbacks.push(task); });
    const report = vi.fn(); const terminal = createTerminalReporter(report);
    const body = { errorCode: "PROVIDER_FAILED", providerStatus: 401 };
    await terminal("job", body); await terminal("job", body);
    body.errorCode = "private changed body"; body.providerStatus = 599;
    expect(afterMock).toHaveBeenCalledOnce(); expect(callbacks).toHaveLength(1); expect(report).not.toHaveBeenCalled();
    await Promise.resolve(callbacks[0]());
    expect(report).toHaveBeenCalledExactlyOnceWith("provider_shared", { code: "SHARED_KEY_REJECTED", providerStatus: 401, key_mode: "shared" });
  });
  it.each(["finalize", "retry"] as const)("%s keeps the complete job response unchanged with stalled, rejecting and throwing reporters", async route => {
    for (const mode of ["stall", "reject", "throw"] as const) {
      const report = vi.fn(() => {
        if (mode === "throw") throw new Error("private reporting failure");
        return mode === "reject" ? Promise.reject(new Error("private reporting failure")) : new Promise<void>(() => undefined);
      });
      terminalMock.mockReset(); terminalMock.mockImplementation(createTerminalReporter(report));
      const body = { error: "Transcription request failed", errorCode: "PROVIDER_FAILED", stage: "gemini", providerStatus: 402, key_mode: "shared" };
      const execute = vi.fn(async () => ({ status: 500, body }));
      const options = { verify: async () => ({ id: "offline-owner" }) as User, execute };
      const handler = route === "finalize" ? createFinalizePost(options) : createRetryPost(options);
      let response: Response | undefined;
      const task = handler(new Request("https://local.invalid/api/transcription/jobs/offline/" + route, { method: "POST" }), { params: Promise.resolve({ jobId: "22222222-2222-4222-8222-222222222222" }) }).then(value => { response = value; });
      await vi.advanceTimersByTimeAsync(0); expect(response).toBeInstanceOf(Response); await task;
      expect(response!.status).toBe(500); expect(response!.headers.get("cache-control")).toBe("no-store");
      expect(await response!.json()).toEqual(body);
      expect(execute).toHaveBeenCalledOnce(); expect(terminalMock).toHaveBeenCalledOnce();
      expect(report).toHaveBeenCalledExactlyOnceWith("provider_shared", { code: "SHARED_KEY_CREDITS_OR_QUOTA", providerStatus: 402, key_mode: "shared" });
    }
  });
  it("retains generic safe classification when status has no new mapping", async () => {
    const report = vi.fn(); await createTerminalReporter(report)("job", { errorCode: "PROVIDER_FAILED", providerStatus: 400 });
    expect(report).toHaveBeenCalledExactlyOnceWith("provider_shared", { code: "PROVIDER_FAILED", providerStatus: 400, key_mode: "shared" });
  });
});
