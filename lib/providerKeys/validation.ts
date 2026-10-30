import "server-only";
import { ProviderKeyError } from "./config";

export function parseProviderKey(value: unknown): string {
  if (typeof value !== "string") throw new ProviderKeyError("KEY_INVALID");
  const trimmed = value.trim();
  if (trimmed.length < 20 || trimmed.length > 200 || /[\s\p{Cc}]/u.test(trimmed)) throw new ProviderKeyError("KEY_INVALID");
  return trimmed;
}
const REJECTION_BODY_BYTES = 8 * 1024;
async function hasInvalidKeyReason(response: Response, signal: AbortSignal): Promise<boolean> {
  const reader = response.body?.getReader();
  if (!reader) return false;
  const bytes = new Uint8Array(REJECTION_BODY_BYTES);
  let size = 0;
  let abortRead = () => {};
  const aborted = new Promise<never>((_, reject) => {
    abortRead = () => reject(new ProviderKeyError("KEY_VALIDATION_UNAVAILABLE"));
  });
  signal.addEventListener("abort", abortRead, { once: true });
  try {
    for (;;) {
      signal.throwIfAborted();
      const { value, done } = await Promise.race([reader.read(), aborted]);
      signal.throwIfAborted();
      if (done) break;
      if (size + value.byteLength > REJECTION_BODY_BYTES) throw new ProviderKeyError("KEY_VALIDATION_UNAVAILABLE");
      bytes.set(value, size); size += value.byteLength;
    }
    const payload: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size)));
    signal.throwIfAborted();
    if (!payload || typeof payload !== "object" || !("error" in payload)) return false;
    const error = payload.error;
    return Boolean(error && typeof error === "object" && "details" in error && Array.isArray(error.details)
      && error.details.some((detail: unknown) => detail && typeof detail === "object" && "reason" in detail && detail.reason === "API_KEY_INVALID"));
  } catch {
    throw new ProviderKeyError("KEY_VALIDATION_UNAVAILABLE");
  } finally {
    signal.removeEventListener("abort", abortRead);
    // Do not let a stalled cancellation extend the validation deadline.
    void reader.cancel().catch(() => undefined);
    bytes.fill(0); reader.releaseLock();
  }
}
export async function validateProviderKey(key: string, fetcher: typeof fetch = fetch): Promise<void> {
  try {
    // Read-only catalog validates key existence, not billing/model eligibility.
    // The key is a header only; never a URL/query or logged response body.
    const signal = AbortSignal.timeout(5000);
    const response = await fetcher("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", { headers: { "x-goog-api-key": key }, signal, cache: "no-store", redirect: "error" });
    if (response.status === 400) {
      if (await hasInvalidKeyReason(response, signal)) throw new ProviderKeyError("KEY_REJECTED");
      throw new ProviderKeyError("KEY_VALIDATION_UNAVAILABLE");
    }
    try {
      if (response.status === 401 || response.status === 403) throw new ProviderKeyError("KEY_REJECTED");
      if (!response.ok) throw new ProviderKeyError("KEY_VALIDATION_UNAVAILABLE");
    } finally { await response.body?.cancel().catch(() => undefined); }
  } catch (error) { if (error instanceof ProviderKeyError) throw error; throw new ProviderKeyError("KEY_VALIDATION_UNAVAILABLE"); }
}
