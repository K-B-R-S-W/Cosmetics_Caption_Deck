import { randomUUID } from "node:crypto";

export type TranscriptionFailureStage =
  | "claim"
  | "download"
  | "gemini"
  | "parse"
  | "db_write"
  | "cleanup";

export type TranscriptionPublicErrorCode =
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
}>;

function safeHttpStatus(value: unknown): number | undefined {
  if (typeof value === "string" && /^\d+$/.test(value)) value = Number(value);
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 100 && value <= 599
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
): SafeTranscriptionError {
  const upstreamStatus = extractSafeUpstreamStatus(internalError);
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
    ...(upstreamStatus === undefined ? {} : { upstreamStatus }),
  });

  return {
    error: "Transcription request failed",
    errorCode,
    correlationId,
    stage,
    ...(upstreamStatus === undefined ? {} : { upstreamStatus }),
  };
}
