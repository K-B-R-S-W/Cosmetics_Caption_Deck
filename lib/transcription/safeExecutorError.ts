import { randomUUID } from "node:crypto";

export type ExecutorPublicErrorCode =
  | "EXECUTOR_JOB_CLAIM_FAILED"
  | "EXECUTOR_EXECUTION_FAILED";

export type ExecutorFailureStage =
  | "claim"
  | "download"
  | "gemini"
  | "parse"
  | "db_write";

export type ExecutorFailureContext = {
  stage?: ExecutorFailureStage;
  upstreamStatus?: number;
};

export type SafeExecutorError = {
  error: "Executor request failed";
  errorCode: ExecutorPublicErrorCode;
  correlationId: string;
  stage?: ExecutorFailureStage;
  upstreamStatus?: number;
};

const EXECUTOR_FAILURE_STAGES = new Set<ExecutorFailureStage>([
  "claim",
  "download",
  "gemini",
  "parse",
  "db_write",
]);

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

function toSafeInteger(value: unknown): number | undefined {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value >= 100 && value <= 599
      ? value
      : undefined;
  }

  if (typeof value !== "string" || !/^\d+$/.test(value)) return undefined;

  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 100 && parsed <= 599
    ? parsed
    : undefined;
}

export function extractNumericUpstreamStatus(error: unknown): number | undefined {
  if ((typeof error !== "object" || error === null) && typeof error !== "function") {
    return undefined;
  }

  for (const property of ["status", "code"] as const) {
    try {
      const value = toSafeInteger(Reflect.get(error, property));
      if (value !== undefined) return value;
    } catch {
      // Treat throwing accessors as untrusted metadata and omit them.
    }
  }

  return undefined;
}

export function safeExecutorError(
  errorCode: ExecutorPublicErrorCode,
  internalError: unknown,
  context: ExecutorFailureContext = {},
  correlationId = randomUUID()
): SafeExecutorError {
  const stage =
    context.stage && EXECUTOR_FAILURE_STAGES.has(context.stage)
      ? context.stage
      : undefined;
  const upstreamStatus = toSafeInteger(context.upstreamStatus);
  const safeContext = {
    ...(stage ? { stage } : {}),
    ...(upstreamStatus !== undefined ? { upstreamStatus } : {}),
  };

  // Never log the raw error here: SDK and database messages can contain keys,
  // signed URLs, or private object paths. The correlation ID links this safe
  // classification to the failed request without reflecting those details.
  console.error("[spike-executor] request failed", {
    correlationId,
    errorCode,
    internalErrorType: classifyInternalError(internalError),
    ...safeContext,
  });

  return {
    error: "Executor request failed",
    errorCode,
    correlationId,
    ...safeContext,
  };
}
