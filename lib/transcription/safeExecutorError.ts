import { randomUUID } from "node:crypto";

export type ExecutorPublicErrorCode =
  | "EXECUTOR_JOB_CLAIM_FAILED"
  | "EXECUTOR_EXECUTION_FAILED";

export type SafeExecutorError = {
  error: "Executor request failed";
  errorCode: ExecutorPublicErrorCode;
  correlationId: string;
};

function classifyInternalError(error: unknown): string {
  if (error instanceof TypeError) return "TypeError";
  if (error instanceof RangeError) return "RangeError";
  if (error instanceof SyntaxError) return "SyntaxError";
  if (error instanceof Error) return "Error";
  if (error === null) return "null";

  const errorType = typeof error;
  return ["string", "number", "boolean", "bigint", "symbol", "undefined"].includes(
    errorType
  )
    ? errorType
    : "unknown";
}

export function safeExecutorError(
  errorCode: ExecutorPublicErrorCode,
  internalError: unknown,
  correlationId = randomUUID()
): SafeExecutorError {
  // Never log the raw error here: SDK and database messages can contain keys,
  // signed URLs, or private object paths. The correlation ID links this safe
  // classification to the failed request without reflecting those details.
  console.error("[spike-executor] request failed", {
    correlationId,
    errorCode,
    internalErrorType: classifyInternalError(internalError),
  });

  return {
    error: "Executor request failed",
    errorCode,
    correlationId,
  };
}
