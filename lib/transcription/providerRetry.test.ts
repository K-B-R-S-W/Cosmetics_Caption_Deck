import { afterEach, expect, it, vi } from "vitest";
import { isRetryableProviderError, retryDelayMs, retryAfterMs, RetryableJsonError, ProviderBlockedError, ProviderBudgetError, withProviderRetry } from "./providerRetry";
afterEach(() => vi.useRealTimers());
it.each([429,500,502,503,504,400,401,403,404])("classifies status %s", (status) => {
  expect(isRetryableProviderError({ status })).toBe([429,500,502,503,504].includes(status));
});
it.each([502,504])("retries HTTP %s and recovers on a later attempt", async (status) => {
  const run = vi.fn().mockRejectedValueOnce({ status }).mockResolvedValue("ok");
  await expect(withProviderRetry({ ...options(), run, sleep: async () => undefined })).resolves.toEqual({ value: "ok", model: "primary", attempts: 2 });
  expect(run).toHaveBeenCalledTimes(2);
  expect(run).toHaveBeenLastCalledWith("primary", 60_000);
});
it.each([[65_000, 2], [110_000, 1]])("stops slow 504 attempts within the 235 s budget after %s ms already elapsed", async (elapsed, attempts) => {
  let now = elapsed;
  const run = vi.fn().mockImplementation(async (_model, timeoutMs) => { now += timeoutMs; throw { status: 504 }; });
  const onAttempt = vi.fn();
  await expect(withProviderRetry({ ...options(), deadline: 235_000, now: () => now, run, onAttempt,
    sleep: async (delay) => { now += delay; },
  })).rejects.toBeInstanceOf(ProviderBudgetError);
  expect(run).toHaveBeenCalledTimes(attempts);
  expect(onAttempt).toHaveBeenCalledTimes(attempts);
  expect(now).toBeLessThan(235_000);
});
it("only retries network, timeout and malformed JSON failures", () => {
  expect(isRetryableProviderError(new TypeError("fetch failed"))).toBe(true);
  expect(isRetryableProviderError(new DOMException("timeout", "TimeoutError"))).toBe(true);
  expect(isRetryableProviderError(new RetryableJsonError())).toBe(true);
  expect(isRetryableProviderError(new ProviderBlockedError())).toBe(false);
  expect(isRetryableProviderError(new Error("unknown"))).toBe(false);
});
it("bounds exponential jitter and honors seconds/date Retry-After", () => {
  expect(retryDelayMs(1, null, () => 0)).toBe(500);
  expect(retryDelayMs(2, null, () => 1)).toBe(2000);
  expect(retryDelayMs(1, { headers: { "retry-after": "3" } }, () => 0)).toBe(3000);
  expect(retryAfterMs({ headers: new Headers({ "retry-after": "Mon, 26 Oct 2026 00:00:03 GMT" }) }, Date.parse("2026-10-26T00:00:00Z"))).toBe(3000);
});
function options() { return { model: "primary", deadline: 280_000, signal: new AbortController().signal, now: () => 0, random: () => 0 }; }
it("backs off with fake timers and publishes attempt numbers", async () => {
  vi.useFakeTimers();
  const run = vi.fn().mockRejectedValueOnce({ status: 429 }).mockRejectedValueOnce({ status: 503 }).mockResolvedValue("ok");
  const onRetry = vi.fn();
  const pending = withProviderRetry({ ...options(), run, onRetry });
  await vi.advanceTimersByTimeAsync(499); expect(run).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1); expect(run).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1000);
  await expect(pending).resolves.toEqual({ value: "ok", model: "primary", attempts: 3 });
  expect(onRetry.mock.calls).toEqual([[2],[3]]);
});
it.each([undefined, "fallback"])("fallback configuration %s", async (fallbackModel) => {
  const run = vi.fn().mockRejectedValue({ status: 500 });
  await expect(withProviderRetry({ ...options(), fallbackModel, run, sleep: async () => undefined })).rejects.toEqual({ status: 500 });
  expect(run).toHaveBeenCalledTimes(fallbackModel ? 4 : 3);
  if (fallbackModel) expect(run).toHaveBeenLastCalledWith("fallback", 60_000);
});
it("records the fallback actually used", async () => {
  const run = vi.fn().mockRejectedValueOnce({ status: 503 }).mockRejectedValueOnce({ status: 503 }).mockRejectedValueOnce({ status: 503 }).mockResolvedValue("ok");
  await expect(withProviderRetry({ ...options(), fallbackModel: "backup", run, sleep: async () => undefined })).resolves.toMatchObject({ model: "backup", attempts: 4 });
});
it.each([400,401,403])("never retries or falls back for %s", async (status) => {
  const run = vi.fn().mockRejectedValue({ status });
  await expect(withProviderRetry({ ...options(), fallbackModel: "backup", run })).rejects.toEqual({ status });
  expect(run).toHaveBeenCalledOnce();
});
it("retries malformed/truncated JSON once, with no fallback after its second failure", async () => {
  const run = vi.fn().mockRejectedValue(new RetryableJsonError());
  await expect(withProviderRetry({ ...options(), fallbackModel: "backup", run, sleep: async () => undefined })).rejects.toBeInstanceOf(RetryableJsonError);
  expect(run).toHaveBeenCalledTimes(2);
});
it("fails before an attempt or backoff that cannot fit the remaining budget", async () => {
  const run = vi.fn().mockRejectedValue({ status: 429, headers: { "retry-after": "300" } });
  await expect(withProviderRetry({ ...options(), deadline: 74_999, run })).rejects.toBeInstanceOf(ProviderBudgetError);
  expect(run).not.toHaveBeenCalled();
  await expect(withProviderRetry({ ...options(), run })).rejects.toBeInstanceOf(ProviderBudgetError);
  expect(run).toHaveBeenCalledOnce();
});
