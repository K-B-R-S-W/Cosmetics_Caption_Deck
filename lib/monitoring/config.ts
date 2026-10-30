// Estimates are local to a page/process, never an organization-wide quota.
export const MONTHLY_BUDGET = { export: 1200, transcription_shared: 1000, transcription_own: 600, runtime_client: 700, runtime_server: 600, ops: 300, reserve: 600 } as const;
export const SOURCE_CATEGORY = {
  export: "export",
  reservation_shared: "transcription_shared", reservation_own: "transcription_own",
  provider_shared: "transcription_shared", provider_own: "transcription_own",
  client_exception: "runtime_client", client_rejection: "runtime_client", error_boundary: "runtime_client",
  server_exception: "runtime_server", executor_setup: "runtime_server", request_limit: "runtime_server", provider_key_settings: "runtime_server",
  cleanup_failure: "ops", overdue_purge: "ops", capacity: "ops", recovery: "ops",
  unknown: "other",
} as const;
export type ErrorSource = keyof typeof SOURCE_CATEGORY;
export type Category = typeof SOURCE_CATEGORY[ErrorSource];
export const CATEGORIES: readonly Category[] = ["export", "transcription_shared", "transcription_own", "runtime_client", "runtime_server", "ops", "other"];
export const SERVER_HOURLY_CAP: Record<Category, number> = { export: 20, transcription_shared: 20, transcription_own: 12, runtime_client: 15, runtime_server: 15, ops: 6, other: 10 };
export const CLIENT_SESSION_CAP = 5;
export const SERVER_WINDOW_MS = 10 * 60 * 1000;
export const MAX_FINGERPRINTS = 500;
export const SINK_TIMEOUT_MS = 1500;
export const BUCKET_LIMITS = {
  elapsed: { limits: [1000, 10000, 60000, 240000], suffix: "ms" },
  verifyMs: { limits: [1000, 5000, 15000, 60000, 125000], suffix: "ms" },
  outputSize: { limits: [1_048_576, 16_777_216, 134_217_728, 536_870_912], suffix: "bytes" },
} as const;
export const CAUSE_CLASSES = ["NotSupportedError", "EncodingError", "OperationError", "QuotaExceededError", "InvalidStateError", "AbortError", "DataError", "TypeError", "RangeError", "SecurityError"] as const;

// Telemetry classifications only; executor/public job error codes are unchanged.
export const SHARED_PROVIDER_STATUS_CODES: Readonly<Record<number, string>> = {
  401: "SHARED_KEY_REJECTED", 403: "SHARED_KEY_REJECTED",
  402: "SHARED_KEY_CREDITS_OR_QUOTA", 429: "SHARED_KEY_CREDITS_OR_QUOTA",
  404: "SHARED_MODEL_UNAVAILABLE",
};
export const SHARED_PROVIDER_ERROR_CODES = [
  "SHARED_KEY_REJECTED", "SHARED_KEY_CREDITS_OR_QUOTA",
  "SHARED_MODEL_UNAVAILABLE", "SHARED_PROVIDER_UNAVAILABLE",
] as const;
