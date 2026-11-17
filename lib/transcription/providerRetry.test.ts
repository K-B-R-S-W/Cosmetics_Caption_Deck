import { afterEach, expect, it, vi } from "vitest";
import {
  isRetryableProviderError,
  retryDelayMs,
  retryAfterMs,
  RetryableJsonError,
  ProviderBlockedError,
  ProviderBudgetError,
  withProviderRetry,
} from "./providerRetry";
import {
  GEMINI_HYDROGEN_ATTEMPT_MS,
  GEMINI_PRO_ATTEMPT_MS,
} from "./geminiModel";

const HYDROGEN = "gemini-4-hydrogen";
const PRO = "gemini-3.1-pro-preview";

afterEach(() => vi.useRealTimers());

it.each([429, 500, 502, 503, 504, 400, 401, 403, 404])("classifies status %s", (status) => {
  expect(isRetryableProviderError({ status })).toEqual([429, 500, 502, 503, 504].includes(status));
});

it.each([502, 504])("retries HTTP %s with the Hydrogen ceiling and recovers", async (status) => {
  const run = vi.fn().mockRejectedValueOnce({ status }).mockResolvedValue("ok");
  await expect(withProviderRetry({ ...options(), run, sleep: async () => undefined })).resolves.toEqual({
    value: "ok",
    model: HYDROGEN,
    attempts: 2,
  });
  expect(run).toHaveBeenCalledTimes(2);
  expect(run).toHaveBeenLastCalledWith(HYDROGEN, GEMINI_HYDROGEN_ATTEMPT_MS);
});

it("uses the Pro ceiling for the fallback attempt", async () => {
  const run = vi.fn().mockRejectedValue({ status: 504 });
  await expect(withProviderRetry({
    ...options(),
    fallbackModel: PRO,
    run,
    sleep: async () => undefined,
  })).rejects.toEqual({ status: 504 });
  expect(run).toHaveBeenCalledTimes(3);
  expect(run.mock.calls.map((call) => call[1])).toEqual([
    GEMINI_HYDROGEN_ATTEMPT_MS,
    GEMINI_HYDROGEN_ATTEMPT_MS,
    GEMINI_PRO_ATTEMPT_MS,
  ]);
  expect(run).toHaveBeenLastCalledWith(PRO, GEMINI_PRO_ATTEMPT_MS);
});

it("moves to the fallback after a Hydrogen timeout instead of trying Hydrogen twice", async () => {
  let now = 0;
  const run = vi.fn().mockImplementation(async (model: string, timeoutMs: number) => {
    if (model === HYDROGEN) {
      now += timeoutMs;
      throw { status: 504 };
    }
    return "ok";
  });
  await expect(withProviderRetry({
    ...options(),
    fallbackModel: PRO,
    deadline: 285_000,
    now: () => now,
    run,
    sleep: async (delay) => { now += delay; },
  })).resolves.toEqual({ value: "ok", model: PRO, attempts: 2 });
  expect(run).toHaveBeenLastCalledWith(PRO, GEMINI_PRO_ATTEMPT_MS);
  expect(now).toBe(GEMINI_HYDROGEN_ATTEMPT_MS);
});

it("still allows a fast 429 retry on Hydrogen", async () => {
  let now = 0;
  const run = vi.fn().mockImplementation(async (model: string, timeoutMs: number) => {
    if (run.mock.calls.length === 1) {
      now += 1_000;
      throw { status: 429 };
    }
    now += 130_000;
    return "ok";
  });
  await expect(withProviderRetry({
    ...options(),
    deadline: 285_000,
    now: () => now,
    run,
    sleep: async (delay) => { now += delay; },
  })).resolves.toEqual({ value: "ok", model: HYDROGEN, attempts: 2 });
  expect(run).toHaveBeenCalledTimes(2);
  expect(now).toBeLessThan(285_000);
});

it("stops inside the 285 s deadline without starting an attempt that cannot fit", async () => {
  let now = 200_000;
  const run = vi.fn();
  await expect(withProviderRetry({
    ...options(),
    deadline: 285_000,
    now: () => now,
    run,
  })).rejects.toBeInstanceOf(ProviderBudgetError);
  expect(run).not.toHaveBeenCalled();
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

function options() {
  return {
    model: HYDROGEN,
    deadline: 285_000,
    signal: new AbortController().signal,
    now: () => 0,
    random: () => 0,
  };
}

it("backs off with fake timers and publishes attempt numbers", async () => {
  vi.useFakeTimers();
  const run = vi.fn().mockRejectedValueOnce({ status: 429 }).mockRejectedValueOnce({ status: 503 }).mockResolvedValue("ok");
  const onRetry = vi.fn();
  const pending = withProviderRetry({ ...options(), fallbackModel: PRO, run, onRetry });
  await vi.advanceTimersByTimeAsync(499); expect(run).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1); expect(run).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1000);
  await expect(pending).resolves.toEqual({ value: "ok", model: PRO, attempts: 3 });
  expect(onRetry.mock.calls).toEqual([[2], [3]]);
});

it("runs two primaries and one fallback at most", async () => {
  const run = vi.fn().mockRejectedValue({ status: 500 });
  await expect(withProviderRetry({ ...options(), fallbackModel: PRO, run, sleep: async () => undefined })).rejects.toEqual({ status: 500 });
  expect(run).toHaveBeenCalledTimes(3);
  expect(run.mock.calls.map((call) => call[0])).toEqual([HYDROGEN, HYDROGEN, PRO]);
});

it("does not use a fallback equal to the primary", async () => {
  const run = vi.fn().mockRejectedValue({ status: 500 });
  await expect(withProviderRetry({ ...options(), fallbackModel: HYDROGEN, run, sleep: async () => undefined })).rejects.toEqual({ status: 500 });
  expect(run).toHaveBeenCalledTimes(2);
  expect(run.mock.calls.every((call) => call[0] === HYDROGEN)).toBe(true);
});

it("records the fallback actually used", async () => {
  const run = vi.fn()
    .mockRejectedValueOnce({ status: 503 })
    .mockRejectedValueOnce({ status: 503 })
    .mockResolvedValue("ok");
  await expect(withProviderRetry({ ...options(), fallbackModel: PRO, run, sleep: async () => undefined })).resolves.toMatchObject({ model: PRO, attempts: 3 });
});

it.each([400, 401, 403])("never retries or falls back for %s", async (status) => {
  const run = vi.fn().mockRejectedValue({ status });
  await expect(withProviderRetry({ ...options(), fallbackModel: PRO, run })).rejects.toEqual({ status });
  expect(run).toHaveBeenCalledOnce();
});

it("retries malformed/truncated JSON once, with no fallback after its second failure", async () => {
  const run = vi.fn().mockRejectedValue(new RetryableJsonError());
  await expect(withProviderRetry({ ...options(), fallbackModel: PRO, run, sleep: async () => undefined })).rejects.toBeInstanceOf(RetryableJsonError);
  expect(run).toHaveBeenCalledTimes(2);
});

it("fails before an attempt or backoff that cannot fit the remaining budget", async () => {
  const run = vi.fn().mockRejectedValue({ status: 429, headers: { "retry-after": "300" } });
  await expect(withProviderRetry({ ...options(), deadline: 174_999, run })).rejects.toBeInstanceOf(ProviderBudgetError);
  expect(run).not.toHaveBeenCalled();
  await expect(withProviderRetry({ ...options(), run })).rejects.toBeInstanceOf(ProviderBudgetError);
  expect(run).toHaveBeenCalledOnce();
});
