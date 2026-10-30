import { afterEach, describe, expect, it, vi } from "vitest";
import { createTerminalReporter } from "./server";
import { withProviderRetry } from "../transcription/providerRetry";
import { ErrorReporter } from "./reporter";
import { installClientReporting } from "./client";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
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
    expect(operation).toHaveBeenCalledTimes(3); expect(attempts).toBe(3); expect(sink).toHaveBeenCalledOnce();
    expect(sink.mock.calls[0][0]).toMatchObject({ category: `transcription_${keyMode}`, key_mode: keyMode, providerAttempts: 3, providerStatus: 503 });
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
