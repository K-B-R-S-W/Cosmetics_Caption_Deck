import { randomUUID } from "node:crypto";
import { readProviderFailureDiagnostics, type ProviderFailureDiagnostics } from "./providerFailureDiagnostics";

import {
  TRANSCRIPTION_VALIDATION_REASONS,
  type TranscriptionValidationReason,
} from "./captionResult";

export type TranscriptionFailureStage =
  | "claim"
  | "download"
  | "gemini"
  | "parse"
  | "db_write"
  | "cleanup";

export type TranscriptionPublicErrorCode =
  | "VIDEO_TOO_LONG" | "AUDIO_TOO_LARGE" | "MEDIA_MISMATCH" | "SLOT_WAIT_TIMEOUT"
  | "PROVIDER_BUDGET_EXHAUSTED" | "PROVIDER_BLOCKED"
  | "TRANSCRIPTION_CLAIM_FAILED"
  | "AUDIO_DOWNLOAD_FAILED"
  | "AUDIO_INVALID"
  | "PROVIDER_TIMEOUT"
  | "PROVIDER_FAILED"
  | "RESULT_INVALID"
  | "PERSISTENCE_FAILED";

export type SafeTranscriptionError = Readonly<{
  error: "Transcription request failed";
  errorCode: TranscriptionPublicErrorCode;
  correlationId: string;
  stage: TranscriptionFailureStage;
  upstreamStatus?: number;
  reason?: TranscriptionValidationReason;
  cueIndex?: number;
  cueCount?: number;
  offendingStart?: number;
  offendingEnd?: number;
  previousEnd?: number;
  audioDurationSeconds?: number;
  maxEnd?: number;
  endPastDurationCount?: number;
  endsNonDecreasing?: boolean;
}> & Partial<ProviderFailureDiagnostics>;

export type TranscriptionValidationDiagnostics = Readonly<{
  reason?: unknown;
  cueIndex?: unknown;
  cueCount?: unknown;
  offendingStart?: unknown;
  offendingEnd?: unknown;
  previousEnd?: unknown;
  audioDurationSeconds?: unknown;
  maxEnd?: unknown;
  endPastDurationCount?: unknown;
  endsNonDecreasing?: unknown;
}>;

function safeHttpStatus(value: unknown): number | undefined {
  if (typeof value === "string" && /^\d+$/.test(value)) value = Number(value);
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 100 && value <= 599
    ? value
    : undefined;
}

function safeNonNegativeNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : undefined;
}

export function extractSafeUpstreamStatus(error: unknown): number | undefined {
  if ((typeof error !== "object" || error === null) && typeof error !== "function") {
    return undefined;
  }
  for (const property of ["status", "code"] as const) {
    try {
      const status = safeHttpStatus(Reflect.get(error, property));
      if (status !== undefined) return status;
    } catch {
      // Throwing accessors are untrusted and deliberately ignored.
    }
  }
  return undefined;
}

export function safeTranscriptionError(
  errorCode: TranscriptionPublicErrorCode,
  stage: TranscriptionFailureStage,
  internalError: unknown,
  correlationId: string = randomUUID(),
  validationDiagnostics?: TranscriptionValidationDiagnostics,
  providerDiagnostics?: ProviderFailureDiagnostics,
): SafeTranscriptionError {
  const providerFailure = (errorCode === "PROVIDER_FAILED" || errorCode === "PROVIDER_TIMEOUT" || errorCode === "PROVIDER_BUDGET_EXHAUSTED")
    ? readProviderFailureDiagnostics(providerDiagnostics) : undefined;
  const upstreamStatus = extractSafeUpstreamStatus(internalError);
  const reason = errorCode === "RESULT_INVALID" &&
      typeof validationDiagnostics?.reason === "string" &&
      TRANSCRIPTION_VALIDATION_REASONS.includes(
        validationDiagnostics.reason as TranscriptionValidationReason,
      )
    ? validationDiagnostics.reason as TranscriptionValidationReason
    : undefined;
  const cueIndex = errorCode === "RESULT_INVALID" &&
      Number.isSafeInteger(validationDiagnostics?.cueIndex) &&
      (validationDiagnostics?.cueIndex as number) >= 0
    ? validationDiagnostics?.cueIndex as number
    : undefined;
  const cueCount = errorCode === "RESULT_INVALID" &&
      Number.isSafeInteger(validationDiagnostics?.cueCount) &&
      (validationDiagnostics?.cueCount as number) >= 0
    ? validationDiagnostics?.cueCount as number
    : undefined;
  const offendingStart = errorCode === "RESULT_INVALID"
    ? safeNonNegativeNumber(validationDiagnostics?.offendingStart)
    : undefined;
  const offendingEnd = errorCode === "RESULT_INVALID"
    ? safeNonNegativeNumber(validationDiagnostics?.offendingEnd)
    : undefined;
  const previousEnd = errorCode === "RESULT_INVALID"
    ? safeNonNegativeNumber(validationDiagnostics?.previousEnd)
    : undefined;
  const audioDurationSeconds = errorCode === "RESULT_INVALID"
    ? safeNonNegativeNumber(validationDiagnostics?.audioDurationSeconds)
    : undefined;
  const maxEnd = errorCode === "RESULT_INVALID"
    ? safeNonNegativeNumber(validationDiagnostics?.maxEnd)
    : undefined;
  const endPastDurationCount = errorCode === "RESULT_INVALID"
    ? safeNonNegativeNumber(validationDiagnostics?.endPastDurationCount)
    : undefined;
  const endsNonDecreasing = errorCode === "RESULT_INVALID" &&
      typeof validationDiagnostics?.endsNonDecreasing === "boolean"
    ? validationDiagnostics.endsNonDecreasing
    : undefined;
  const internalErrorType = internalError instanceof TypeError
    ? "TypeError"
    : internalError instanceof Error
      ? "Error"
      : typeof internalError;

  // Raw errors can include credentials, signed URLs, object paths, provider
  // payloads, or SQL text. Log only fixed vocabulary plus a correlation ID.
  console.error("[transcription-executor] request failed", {
    correlationId,
    errorCode,
    stage,
    internalErrorType,
    ...providerFailure,
    ...(upstreamStatus === undefined ? {} : { upstreamStatus }),
    ...(reason === undefined ? {} : { reason }),
    ...(cueIndex === undefined ? {} : { cueIndex }),
    ...(cueCount === undefined ? {} : { cueCount }),
    ...(offendingStart === undefined ? {} : { offendingStart }),
    ...(offendingEnd === undefined ? {} : { offendingEnd }),
    ...(previousEnd === undefined ? {} : { previousEnd }),
    ...(audioDurationSeconds === undefined ? {} : { audioDurationSeconds }),
    ...(maxEnd === undefined ? {} : { maxEnd }),
    ...(endPastDurationCount === undefined ? {} : { endPastDurationCount }),
    ...(endsNonDecreasing === undefined ? {} : { endsNonDecreasing }),
  });

  return {
    error: "Transcription request failed",
    errorCode,
    correlationId,
    stage,
    ...providerFailure,
    ...(upstreamStatus === undefined ? {} : { upstreamStatus }),
    ...(reason === undefined ? {} : { reason }),
    ...(cueIndex === undefined ? {} : { cueIndex }),
    ...(cueCount === undefined ? {} : { cueCount }),
    ...(offendingStart === undefined ? {} : { offendingStart }),
    ...(offendingEnd === undefined ? {} : { offendingEnd }),
    ...(previousEnd === undefined ? {} : { previousEnd }),
    ...(audioDurationSeconds === undefined ? {} : { audioDurationSeconds }),
    ...(maxEnd === undefined ? {} : { maxEnd }),
    ...(endPastDurationCount === undefined ? {} : { endPastDurationCount }),
    ...(endsNonDecreasing === undefined ? {} : { endsNonDecreasing }),
  };
}
