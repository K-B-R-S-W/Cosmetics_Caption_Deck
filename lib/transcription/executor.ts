import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";

import type { AllowedGeminiModel } from "./geminiModel";
import { ALLOWED_GEMINI_MODELS } from "./geminiModel";
import {
  TranscriptionValidationError,
  validateCaptionResult,
  validatePcmWav,
  type ValidatedCaptionResult,
} from "./captionResult";
import { EXECUTOR_TIMING } from "./executorTiming";
import {
  safeTranscriptionError,
  type SafeTranscriptionError,
  type TranscriptionFailureStage,
  type TranscriptionPublicErrorCode,
} from "./safeTranscriptionError";

export const TRANSCRIPTION_PROMPT =
  'Transcribe this audio exactly as spoken (Sinhala in Sinhala script, English words in English). Return ONLY a JSON array [{"start":0.0,"end":2.5,"text":"..."}] in seconds, 1-2 short sentences per item. Return raw JSON without markdown code fences.';

export type ExecutionMode = "initial" | "retry";

export type ClaimRow = Readonly<{
  outcome_code: string;
  claimed_audio_path?: string | null;
  claimed_project_id?: string | null;
  claimed_expected_audio_bytes?: number | null;
  claimed_actual_audio_bytes?: number | null;
  claimed_model?: string | null;
  claimed_attempt_count?: number | null;
  persisted_result?: unknown;
  persisted_metadata?: unknown;
  persisted_cleanup_pending?: boolean | null;
}>;

export type CompletionRow = Readonly<{
  outcome_code: string;
  cleanup_audio_path?: string | null;
  cleanup_token?: string | null;
  stored_result?: unknown;
  stored_metadata?: unknown;
}>;

export type FailureRow = Readonly<{
  outcome_code: string;
  cleanup_audio_path?: string | null;
  cleanup_token?: string | null;
  retry_until?: string | null;
}>;

type RpcResult<T> = Promise<{ data: T | null; error: unknown | null }>;

export interface ExecutorDependencies {
  claim: (input: {
    mode: ExecutionMode;
    userId: string;
    jobId: string;
    leaseOwner: string;
  }) => RpcResult<ClaimRow>;
  download: (path: string, signal: AbortSignal) => Promise<Blob>;
  generate: (input: {
    model: AllowedGeminiModel;
    audioBase64: string;
    prompt: string;
    signal: AbortSignal;
    timeoutMs: number;
  }) => Promise<{ text: string }>;
  complete: (input: {
    jobId: string;
    leaseOwner: string;
    result: ValidatedCaptionResult;
    metadata: Record<string, unknown>;
  }) => RpcResult<CompletionRow>;
  fail: (input: {
    jobId: string;
    leaseOwner: string;
    errorCode: TranscriptionPublicErrorCode;
  }) => RpcResult<FailureRow>;
  deleteObject: (path: string) => Promise<{ error: unknown | null }>;
  markCleanupSucceeded: (jobId: string, token: string) => Promise<boolean>;
  markCleanupFailed: (jobId: string, token: string) => Promise<boolean>;
  now?: () => number;
  createLeaseOwner?: () => string;
}

export type ExecutorResponse = Readonly<{
  status: number;
  body: Record<string, unknown>;
}>;

class ExecutionFailure extends Error {
  constructor(
    readonly publicCode: TranscriptionPublicErrorCode,
    readonly stage: TranscriptionFailureStage,
    readonly causeValue: unknown,
  ) {
    super(publicCode);
    this.name = "ExecutionFailure";
  }
}

function duration(now: () => number, start: number): number {
  return Math.max(0, Math.round(now() - start));
}

function isAllowedModel(value: unknown): value is AllowedGeminiModel {
  return typeof value === "string" &&
    ALLOWED_GEMINI_MODELS.includes(value as AllowedGeminiModel);
}

function claimResponse(row: ClaimRow): ExecutorResponse | null {
  switch (row.outcome_code) {
    case "ALREADY_COMPLETED":
      return {
        status: 200,
        body: {
          success: true,
          status: "completed",
          result: row.persisted_result,
          metadata: row.persisted_metadata,
          cleanupPending: Boolean(row.persisted_cleanup_pending),
          replayed: true,
        },
      };
    case "ALREADY_PROCESSING":
      return { status: 202, body: { success: true, status: "processing" } };
    case "JOB_NOT_FOUND":
      return { status: 404, body: { error: "Job not found", errorCode: "JOB_NOT_FOUND" } };
    case "RETRY_NOT_AVAILABLE":
      return { status: 409, body: { error: "Retry is not available", errorCode: "RETRY_NOT_AVAILABLE" } };
    case "JOB_NOT_READY":
      return { status: 409, body: { error: "Job is not ready", errorCode: "JOB_NOT_READY" } };
    case "AUDIO_NOT_AVAILABLE":
      return { status: 422, body: { error: "Audio is not available", errorCode: "AUDIO_NOT_AVAILABLE" } };
    case "AUDIO_TYPE_INVALID":
    case "AUDIO_SIZE_INVALID":
      return { status: 422, body: { error: "Audio is invalid", errorCode: row.outcome_code } };
    default:
      return null;
  }
}

async function cleanupNow(
  jobId: string,
  path: string | null | undefined,
  token: string | null | undefined,
  dependencies: ExecutorDependencies,
): Promise<{ cleanupPending: boolean; cleanupMs: number }> {
  const now = dependencies.now ?? performance.now.bind(performance);
  const started = now();
  if (!path || !token) return { cleanupPending: Boolean(path), cleanupMs: duration(now, started) };

  try {
    const deletion = await dependencies.deleteObject(path);
    if (deletion.error) {
      await dependencies.markCleanupFailed(jobId, token);
      return { cleanupPending: true, cleanupMs: duration(now, started) };
    }
    const marked = await dependencies.markCleanupSucceeded(jobId, token);
    return { cleanupPending: !marked, cleanupMs: duration(now, started) };
  } catch {
    try {
      await dependencies.markCleanupFailed(jobId, token);
    } catch {
      // The durable claim expires and Cron retries even if this acknowledgement fails.
    }
    return { cleanupPending: true, cleanupMs: duration(now, started) };
  }
}

async function persistFailure(
  jobId: string,
  leaseOwner: string,
  failure: ExecutionFailure,
  dependencies: ExecutorDependencies,
): Promise<ExecutorResponse> {
  let persisted: Awaited<ReturnType<ExecutorDependencies["fail"]>>;
  try {
    persisted = await dependencies.fail({
      jobId,
      leaseOwner,
      errorCode: failure.publicCode,
    });
  } catch (error) {
    const safe = safeTranscriptionError("PERSISTENCE_FAILED", "db_write", error);
    return { status: 500, body: safe };
  }
  if (persisted.error || !persisted.data || persisted.data.outcome_code !== "FAILED") {
    const safe = safeTranscriptionError("PERSISTENCE_FAILED", "db_write", persisted.error);
    return { status: 500, body: safe };
  }

  if (persisted.data.cleanup_audio_path && persisted.data.cleanup_token) {
    await cleanupNow(
      jobId,
      persisted.data.cleanup_audio_path,
      persisted.data.cleanup_token,
      dependencies,
    );
  }

  const safe = safeTranscriptionError(
    failure.publicCode,
    failure.stage,
    failure.causeValue,
  );
  return {
    status: failure.publicCode === "PROVIDER_TIMEOUT" ? 504 : 500,
    body: {
      ...safe,
      retryAvailableUntil: persisted.data.retry_until ?? null,
    },
  };
}

export async function executeTranscriptionJob(
  input: Readonly<{ mode: ExecutionMode; userId: string; jobId: string }>,
  dependencies: ExecutorDependencies,
): Promise<ExecutorResponse> {
  const now = dependencies.now ?? performance.now.bind(performance);
  const totalStarted = now();
  const leaseOwner = dependencies.createLeaseOwner?.() ?? randomUUID();
  const overallController = new AbortController();
  const overallTimer = setTimeout(
    () => overallController.abort(new Error("OVERALL_DEADLINE")),
    EXECUTOR_TIMING.overallDeadlineMs,
  );

  let claim: Awaited<ReturnType<ExecutorDependencies["claim"]>>;
  try {
    claim = await dependencies.claim({ ...input, leaseOwner });
  } catch (error) {
    clearTimeout(overallTimer);
    return {
      status: 500,
      body: safeTranscriptionError("TRANSCRIPTION_CLAIM_FAILED", "claim", error),
    };
  }
  if (claim.error || !claim.data) {
    clearTimeout(overallTimer);
    return {
      status: 500,
      body: safeTranscriptionError("TRANSCRIPTION_CLAIM_FAILED", "claim", claim.error),
    };
  }
  if (claim.data.outcome_code !== "CLAIMED") {
    clearTimeout(overallTimer);
    return claimResponse(claim.data) ?? {
      status: 500,
      body: safeTranscriptionError("TRANSCRIPTION_CLAIM_FAILED", "claim", null),
    };
  }

  const path = claim.data.claimed_audio_path;
  const expectedBytes = claim.data.claimed_expected_audio_bytes;
  const model = claim.data.claimed_model;
  if (!path || !Number.isSafeInteger(expectedBytes) || !isAllowedModel(model)) {
    clearTimeout(overallTimer);
    return persistFailure(
      input.jobId,
      leaseOwner,
      new ExecutionFailure("PERSISTENCE_FAILED", "claim", null),
      dependencies,
    );
  }

  let downloadMs = 0;
  let geminiMs = 0;
  let parseMs = 0;
  try {
    const downloadStarted = now();
    let audioBlob: Blob;
    let audioBuffer: ArrayBuffer;
    try {
      audioBlob = await dependencies.download(path, overallController.signal);
      audioBuffer = await audioBlob.arrayBuffer();
    } catch (error) {
      throw new ExecutionFailure("AUDIO_DOWNLOAD_FAILED", "download", error);
    }
    downloadMs = duration(now, downloadStarted);

    let wav;
    try {
      wav = validatePcmWav(audioBuffer, expectedBytes as number);
    } catch (error) {
      throw new ExecutionFailure("AUDIO_INVALID", "download", error);
    }

    const geminiStarted = now();
    let providerText: string;
    try {
      const response = await dependencies.generate({
        model,
        audioBase64: Buffer.from(wav.bytes).toString("base64"),
        prompt: TRANSCRIPTION_PROMPT,
        signal: overallController.signal,
        timeoutMs: EXECUTOR_TIMING.geminiDeadlineMs,
      });
      providerText = response.text;
    } catch (error) {
      const timedOut = overallController.signal.aborted ||
        (error instanceof Error && /abort|timeout/i.test(error.name));
      throw new ExecutionFailure(
        timedOut ? "PROVIDER_TIMEOUT" : "PROVIDER_FAILED",
        "gemini",
        error,
      );
    }
    geminiMs = duration(now, geminiStarted);

    const parseStarted = now();
    let result: ValidatedCaptionResult;
    try {
      result = validateCaptionResult(providerText, wav.durationSeconds);
    } catch (error) {
      const code = error instanceof TranscriptionValidationError
        ? error.code
        : "RESULT_INVALID";
      throw new ExecutionFailure(code, "parse", error);
    }
    parseMs = duration(now, parseStarted);

    const dbStarted = now();
    const metadata = {
      model,
      attempt: claim.data.claimed_attempt_count,
      audio: {
        bytes: wav.bytes.byteLength,
        durationSeconds: wav.durationSeconds,
        sampleRate: wav.sampleRate,
        channels: wav.channels,
        bitsPerSample: wav.bitsPerSample,
      },
      timings: { downloadMs, geminiMs, parseMs },
    };
    const completed = await dependencies.complete({
      jobId: input.jobId,
      leaseOwner,
      result,
      metadata,
    });
    const dbWriteMs = duration(now, dbStarted);
    if (completed.error || !completed.data) {
      throw new ExecutionFailure("PERSISTENCE_FAILED", "db_write", completed.error);
    }
    if (completed.data.outcome_code === "LEASE_LOST") {
      return {
        status: 409,
        body: { error: "The execution lease expired", errorCode: "LEASE_LOST" },
      };
    }
    if (!["COMPLETED", "ALREADY_COMPLETED"].includes(completed.data.outcome_code)) {
      throw new ExecutionFailure("PERSISTENCE_FAILED", "db_write", null);
    }

    const cleanup = await cleanupNow(
      input.jobId,
      completed.data.cleanup_audio_path,
      completed.data.cleanup_token,
      dependencies,
    );
    return {
      status: 200,
      body: {
        success: true,
        status: "completed",
        result: completed.data.stored_result ?? result,
        metadata: completed.data.stored_metadata ?? metadata,
        cleanupPending: cleanup.cleanupPending,
        stats: {
          model,
          downloadMs,
          geminiMs,
          parseMs,
          dbWriteMs,
          cleanupMs: cleanup.cleanupMs,
          totalMs: duration(now, totalStarted),
        },
      },
    };
  } catch (error) {
    const failure = error instanceof ExecutionFailure
      ? error
      : new ExecutionFailure("PERSISTENCE_FAILED", "db_write", error);
    return persistFailure(input.jobId, leaseOwner, failure, dependencies);
  } finally {
    clearTimeout(overallTimer);
  }
}
