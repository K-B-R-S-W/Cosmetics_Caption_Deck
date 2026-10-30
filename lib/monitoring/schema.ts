import { EXPORT_ERROR_MESSAGES } from "../export/exportErrors";
import { ALLOWED_GEMINI_MODELS } from "../transcription/geminiModel";
import { BUCKET_LIMITS, CAUSE_CLASSES, SHARED_PROVIDER_ERROR_CODES, SOURCE_CATEGORY, type Category, type ErrorSource } from "./config";

export const ERROR_CODES = [...Object.keys(EXPORT_ERROR_MESSAGES), ...SHARED_PROVIDER_ERROR_CODES, "VIDEO_TOO_LONG", "AUDIO_TOO_LARGE", "MEDIA_MISMATCH", "SLOT_WAIT_TIMEOUT", "PROVIDER_BUDGET_EXHAUSTED", "PROVIDER_BLOCKED", "TRANSCRIPTION_CLAIM_FAILED", "AUDIO_DOWNLOAD_FAILED", "AUDIO_INVALID", "PROVIDER_TIMEOUT", "PROVIDER_FAILED", "RESULT_INVALID", "PERSISTENCE_FAILED", "RESERVATION_FAILED", "EXECUTOR_UNAVAILABLE", "RUNTIME_ERROR", "REQUEST_TOO_LARGE", "CLEANUP_FAILED", "PURGE_OVERDUE", "CAPACITY_WARNING", "OPS_RECOVERED", "OTHER_ERROR", "KEY_UNAVAILABLE", "KEY_VALIDATION_UNAVAILABLE"] as const;
const STAGES = ["Preparing", "Encoding", "Finalizing", "Verifying", "Done", "export", "claim", "download", "gemini", "parse", "db_write", "cleanup", "reservation", "finalize", "retry", "runtime", "request", "ops", "other"];
export type SafeEvent = { code: string; stage: string; category: Category; key_mode?: "shared" | "own"; cause_class: string; release?: string; environment?: string; correlationId?: string; browser?: string; resolution?: string; quality?: string; elapsed?: string; verifyMs?: string; outputSize?: string; method?: "GET" | "PUT" | "DELETE"; status?: number; providerStatus?: number; providerAttempts?: number; model?: string; repeatCount?: number };
export function causeClass(error: unknown): string {
  try {
    const name = error && (typeof error === "object" || typeof error === "function") ? Reflect.get(error, "name") : undefined;
    return CAUSE_CLASSES.includes(name) ? name : "other";
  } catch { return "other"; }
}
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}
function bucket(value: unknown, thresholds: readonly number[], suffix: string): string | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return undefined;
  const threshold = thresholds.find(n => value < n);
  return threshold ? `lt_${threshold}${suffix}` : `gte_${thresholds.at(-1)}${suffix}`;
}
// Construct a new object: no message, stack, URL, account identifier or arbitrary tag survives.
export function sanitizeEvent(source: ErrorSource, input: unknown): SafeEvent {
  const v = record(input);
  const result: SafeEvent = { code: typeof v.code === "string" && ERROR_CODES.includes(v.code) ? v.code : "OTHER_ERROR", stage: typeof v.stage === "string" && STAGES.includes(v.stage) ? v.stage : "other", category: SOURCE_CATEGORY[source] ?? "other", cause_class: typeof v.cause_class === "string" && (CAUSE_CLASSES as readonly string[]).includes(v.cause_class) ? v.cause_class : "other" };
  const enums: Record<string, readonly string[]> = { method: ["GET", "PUT", "DELETE"], key_mode: ["shared", "own"], environment: ["production", "preview", "development", "test"], browser: ["Chrome", "Safari", "Firefox", "Edge", "other"], resolution: ["original", "1080p", "720p"], quality: ["high", "medium", "low"], model: ALLOWED_GEMINI_MODELS };
  const out = result as unknown as Record<string, unknown>;
  for (const [key, allowed] of Object.entries(enums)) if (typeof v[key] === "string" && allowed.includes(v[key] as string)) out[key] = v[key];
  if (typeof v.release === "string" && /^[a-f0-9]{7,40}$/.test(v.release)) result.release = v.release;
  if (typeof v.correlationId === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v.correlationId)) result.correlationId = v.correlationId;
  for (const key of ["status", "providerStatus", "providerAttempts", "repeatCount"] as const) {
    const n = v[key];
    if (typeof n === "number" && Number.isSafeInteger(n) && n >= ((key === "status" || key === "providerStatus") ? 100 : 1) && n <= ((key === "status" || key === "providerStatus") ? 599 : key === "providerAttempts" ? 4 : 1_000_000)) result[key] = n;
  }
  for (const key of Object.keys(BUCKET_LIMITS) as Array<keyof typeof BUCKET_LIMITS>) {
    const { limits, suffix } = BUCKET_LIMITS[key];
    result[key] = bucket(v[key], limits, suffix);
  }
  return Object.fromEntries(Object.entries(result).filter(([, value]) => value !== undefined)) as SafeEvent;
}

// Already-bucketed events cross the SDK boundary a second time. Reconstruct strictly.
export function scrubTransport(input: unknown): SafeEvent | null {
  const v = record(input);
  const source = (Object.keys(SOURCE_CATEGORY) as ErrorSource[]).find(k => SOURCE_CATEGORY[k] === v.category);
  if (!source) return null;
  const clean = sanitizeEvent(source, v);
  for (const key of Object.keys(BUCKET_LIMITS) as Array<keyof typeof BUCKET_LIMITS>) {
    const { limits, suffix } = BUCKET_LIMITS[key];
    const allowed = [...limits.map(n => `lt_${n}${suffix}`), `gte_${limits.at(-1)}${suffix}`];
    if (typeof v[key] === "string" && allowed.includes(v[key] as string)) clean[key] = v[key] as string;
  }
  return clean;
}
