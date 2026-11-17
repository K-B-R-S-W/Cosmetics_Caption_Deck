import { geminiModelProfile } from "./geminiModel";
import { extractSafeUpstreamStatus } from "./safeTranscriptionError";

export const PROVIDER_RETRY = Object.freeze({
  primaryAttempts: 2,
  fallbackAttempts: 1,
  marginMs: 15_000,
  baseDelayMs: 1_000,
  waitingMs: 60_000,
  slotPollMs: 1_000,
});
export class RetryableJsonError extends Error {}
export class ProviderBlockedError extends Error {}
export class ProviderBudgetError extends Error {}

export function isRetryableProviderError(error: unknown): boolean {
  if (error instanceof ProviderBlockedError) return false;
  if (error instanceof RetryableJsonError) return true;
  const status = extractSafeUpstreamStatus(error);
  if (status !== undefined) return [429, 500, 502, 503, 504].includes(status);
  return error instanceof Error && (error instanceof TypeError || /AbortError|TimeoutError|NetworkError/.test(error.name)
    || /^(ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND)$/.test(String((error as Error & { code?: string }).code)));
}

export function retryAfterMs(error: unknown, now = Date.now()): number {
  if (!error || typeof error !== "object") return 0;
  const headers = (error as { headers?: Headers | Record<string, string>; response?: { headers?: Headers } }).headers
    ?? (error as { response?: { headers?: Headers } }).response?.headers;
  const value = headers instanceof Headers ? headers.get("retry-after") : headers?.["retry-after"];
  if (!value) return 0;
  const seconds = Number(value);
  return Number.isFinite(seconds) ? Math.max(0, seconds * 1_000) : Math.max(0, Date.parse(value) - now) || 0;
}
export function retryDelayMs(attempt: number, error: unknown, random = Math.random, wallNow = Date.now()): number {
  const base = PROVIDER_RETRY.baseDelayMs * 2 ** (attempt - 1);
  return Math.max(base * (0.5 + Math.max(0, Math.min(1, random())) * 0.5), retryAfterMs(error, wallNow));
}
export function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => { clearTimeout(timer); signal.removeEventListener("abort", abort); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, ms);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
  });
}

export async function withProviderRetry<T>(input: {
  model: string; fallbackModel?: string; deadline: number; signal: AbortSignal;
  run: (model: string, timeoutMs: number) => Promise<T>;
  onRetry?: (attempt: number) => Promise<void>;
  onAttempt?: (attempt: number, fallback: boolean) => void;
  now?: () => number; sleep?: typeof abortableSleep; random?: () => number;
}): Promise<{ value: T; model: string; attempts: number }> {
  const now = input.now ?? performance.now.bind(performance);
  let jsonFailures = 0;
  let lastError: unknown;
  const fallbackModel =
    input.fallbackModel && input.fallbackModel !== input.model
      ? input.fallbackModel
      : undefined;
  const models = [input.model, ...(fallbackModel ? [fallbackModel] : [])];
  let attempts = 0;
  for (let modelIndex = 0; modelIndex < models.length; modelIndex++) {
    const limit = modelIndex === 0
      ? PROVIDER_RETRY.primaryAttempts
      : PROVIDER_RETRY.fallbackAttempts;
    const profile = geminiModelProfile(models[modelIndex]);
    for (let attempt = 1; attempt <= limit; attempt++) {
      input.signal.throwIfAborted();
      if (input.deadline - now() < profile.attemptMs + PROVIDER_RETRY.marginMs) {
        if (modelIndex === 0 && fallbackModel) break;
        throw new ProviderBudgetError("PROVIDER_BUDGET_EXHAUSTED");
      }
      attempts++;
      if (attempts > 1) await input.onRetry?.(attempts);
      try {
        input.onAttempt?.(attempts, modelIndex > 0);
        return { value: await input.run(models[modelIndex], profile.attemptMs), model: models[modelIndex], attempts };
      }
      catch (error) {
        lastError = error;
        if (input.signal.aborted || !isRetryableProviderError(error)) throw error;
        if (error instanceof RetryableJsonError && ++jsonFailures > 1) throw error;
        if (attempt === limit && modelIndex === models.length - 1) break;
        const delay = retryDelayMs(attempt, error, input.random);
        if (input.deadline - now() < delay + profile.attemptMs + PROVIDER_RETRY.marginMs) {
          if (modelIndex === 0 && fallbackModel) break;
          throw new ProviderBudgetError("PROVIDER_BUDGET_EXHAUSTED");
        }
        await (input.sleep ?? abortableSleep)(delay, input.signal);
      }
    }
  }
  throw lastError;
}
