import "server-only";
import { ProviderKeyError } from "./config";

export function parseProviderKey(value: unknown): string {
  if (typeof value !== "string") throw new ProviderKeyError("KEY_INVALID");
  const trimmed = value.trim();
  if (trimmed.length < 20 || trimmed.length > 200 || /[\s\p{Cc}]/u.test(trimmed)) throw new ProviderKeyError("KEY_INVALID");
  return trimmed;
}
export async function validateProviderKey(key: string, fetcher: typeof fetch = fetch): Promise<void> {
  try {
    // Read-only catalog validates key existence, not billing/model eligibility.
    // The key is a header only; never a URL/query or logged response body.
    const response = await fetcher("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", { headers: { "x-goog-api-key": key }, signal: AbortSignal.timeout(5000), cache: "no-store", redirect: "error" });
    try {
      if (response.status === 401 || response.status === 403) throw new ProviderKeyError("KEY_REJECTED");
      if (!response.ok) throw new ProviderKeyError("KEY_VALIDATION_UNAVAILABLE");
    } finally { await response.body?.cancel().catch(() => undefined); }
  } catch (error) { if (error instanceof ProviderKeyError) throw error; throw new ProviderKeyError("KEY_VALIDATION_UNAVAILABLE"); }
}
