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
import { DURATION_TOLERANCE_SECONDS, MAX_TRANSCRIPTION_SECONDS, MAX_TRANSCRIPTION_AUDIO_BYTES } from "./audioLimits";
import { abortableSleep, PROVIDER_RETRY, ProviderBlockedError, ProviderBudgetError, RetryableJsonError, withProviderRetry } from "./providerRetry";
import {
  extractSafeUpstreamStatus,
  safeTranscriptionError,
  type TranscriptionFailureStage,
  type TranscriptionPublicErrorCode,
  type TranscriptionValidationDiagnostics,
} from "./safeTranscriptionError";
import type { ProviderFailureDiagnostics } from "./providerFailureDiagnostics";
import { buildWordSnapshot } from "@/lib/aligner/snapshot";

export const TRANSCRIPTION_PROMPT =
  'Transcribe this audio exactly as spoken (Sinhala in Sinhala script, English words in English). Return ONLY a JSON array [{"start":0.0,"end":2.5,"text":"..."}] in seconds, 1-2 short sentences per item. Return raw JSON without markdown code fences.';

const NUMERIC_TIMESTAMP_INSTRUCTION =
  'Return ONLY a JSON array [{"start":0.0,"end":2.5,"text":"..."}] in seconds,';
const MMSS_TIMESTAMP_INSTRUCTION =
  'Return ONLY a JSON array [{"start":"00:00.0","end":"00:02.5","text":"..."}] with start and end as "MM:SS" strings,';
const MMSS_TIMESTAMP_PATTERN = /^(\d{1,3}):([0-5]\d(?:\.\d+)?)$/;

export function buildTranscriptionPrompt(audioDurationSeconds: number): string {
  const mmssPrompt = TRANSCRIPTION_PROMPT.replace(
    NUMERIC_TIMESTAMP_INSTRUCTION,
    MMSS_TIMESTAMP_INSTRUCTION,
  );
  return `${mmssPrompt} The audio is exactly ${audioDurationSeconds} seconds long. ` +
    `No timestamp may exceed ${audioDurationSeconds} seconds. Include words for every segment: [{"text":"word","start":0.0,"end":0.5}], with numeric absolute seconds and one entry per whitespace-delimited word.`;
}

function parseMmSsTimestamp(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = MMSS_TIMESTAMP_PATTERN.exec(value.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function convertMmSsCaptionTimestamps(text: string): string {
  const trimmed = text.trim();
  const unfenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed)?.[1] ?? trimmed;
  let parsed: unknown;
  try {
    parsed = JSON.parse(unfenced);
  } catch {
    return text;
  }

  const candidate = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object" &&
        Array.isArray((parsed as { captions?: unknown }).captions)
      ? (parsed as { captions: unknown[] }).captions
      : null;
  if (!candidate) return text;

  const converted = candidate.map((item, cueIndex) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return item;
    const record = item as Record<string, unknown>;
    const start = parseMmSsTimestamp(record.start);
    const end = parseMmSsTimestamp(record.end);
    if (start === null || end === null) {
      throw new TranscriptionValidationError(
        "RESULT_INVALID",
        "BAD_TIMESTAMP_FORMAT",
        cueIndex,
        candidate.length,
      );
    }
    return { ...record, start, end };
  });

  return JSON.stringify(
    Array.isArray(parsed)
      ? converted
      : { ...(parsed as Record<string, unknown>), captions: converted },
  );
}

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
  keyMode?: () => "shared" | "own";
  rejectUpload?: (userId: string, jobId: string, errorCode: string) => Promise<void>;
  acquireSlot?: (jobId: string, leaseOwner: string) => Promise<"acquired" | "waiting" | "cancelled" | "lost">;
  releaseSlot?: (jobId: string, leaseOwner: string) => Promise<void>;
  progress?: (jobId: string, leaseOwner: string, phase: "running" | "retrying", attempt: number) => Promise<boolean>;
  isCancelled?: (jobId: string) => Promise<boolean>;
  declaredDuration?: (jobId: string) => Promise<number | null>;
  fallbackModel?: string;
  sleep?: typeof abortableSleep;
  random?: () => number;
  claim: (input: {
    mode: ExecutionMode;
    userId: string;
    jobId: string;
    leaseOwner: string;
  }) => RpcResult<ClaimRow>;
  download: (path: string, signal: AbortSignal) => Promise<Blob>;
  generate: (input: {
    model: string;
    audioBase64: string;
    prompt: string;
    signal: AbortSignal;
    timeoutMs: number;
  }) => Promise<{ text: string; finishReason?: string }>;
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
  alignment?: Readonly<{
    maxAudioSec: number;
    enqueue: (input: {
      jobId: string;
      userId: string;
      wordSnapshot: readonly { id: string; text: string }[];
      durationSeconds: number;
    }) => Promise<{ enqueued: boolean; shouldStart: boolean }>;
  }>;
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
    readonly validationDiagnostics?: TranscriptionValidationDiagnostics,
    readonly providerDiagnostics?: ProviderFailureDiagnostics,
  ) {
    super(publicCode);
    this.name = "ExecutionFailure";
  }
}

type PartialExecutionStats = {
  model?: string;
  downloadMs?: number;
  geminiMs?: number;
  parseMs?: number;
  dbWriteMs?: number;
  cleanupMs?: number;
};

function duration(now: () => number, start: number): number {
  return Math.max(0, Math.round(now() - start));
}

function isAllowedModel(value: unknown): value is AllowedGeminiModel {
  return typeof value === "string" &&
    ALLOWED_GEMINI_MODELS.includes(value as AllowedGeminiModel);
}

function claimResponse(row: ClaimRow): ExecutorResponse | null {
  switch (row.outcome_code) {
    case "CANCELLED":
      return { status: 200, body: { success: true, status: "cancelled" } };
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
    case "AUDIO_TOO_LARGE":
    case "MEDIA_MISMATCH":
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
  stats: PartialExecutionStats,
  totalStarted: number,
): Promise<ExecutorResponse> {
  const now = dependencies.now ?? performance.now.bind(performance);
  const failureWriteStarted = now();
  let persisted: Awaited<ReturnType<ExecutorDependencies["fail"]>>;
  try {
    if (await dependencies.isCancelled?.(jobId)) return { status: 200, body: { status: "cancelled" } };
    persisted = await dependencies.fail({
      jobId,
      leaseOwner,
      errorCode: failure.publicCode,
    });
  } catch (error) {
    stats.dbWriteMs ??= duration(now, failureWriteStarted);
    const safe = safeTranscriptionError("PERSISTENCE_FAILED", "db_write", error);
    return {
      status: 500,
      body: { ...safe, stats: { ...stats, totalMs: duration(now, totalStarted) } },
    };
  }
  stats.dbWriteMs ??= duration(now, failureWriteStarted);
  if (persisted.error || !persisted.data || persisted.data.outcome_code !== "FAILED") {
    const safe = safeTranscriptionError("PERSISTENCE_FAILED", "db_write", persisted.error);
    return {
      status: 500,
      body: { ...safe, stats: { ...stats, totalMs: duration(now, totalStarted) } },
    };
  }

  if (persisted.data.cleanup_audio_path && persisted.data.cleanup_token) {
    const cleanup = await cleanupNow(
      jobId,
      persisted.data.cleanup_audio_path,
      persisted.data.cleanup_token,
      dependencies,
    );
    stats.cleanupMs = cleanup.cleanupMs;
  }

  const safe = safeTranscriptionError(
    failure.publicCode,
    failure.stage,
    failure.causeValue,
    undefined,
    failure.validationDiagnostics,
    failure.providerDiagnostics,
  );
  return {
    status: failure.publicCode === "PROVIDER_TIMEOUT" ? 504 : 500,
    body: {
      ...safe,
      retryAvailableUntil: persisted.data.retry_until ?? null,
      stats: { ...stats, totalMs: duration(now, totalStarted) },
    },
  };
}

export async function executeTranscriptionJob(
  input: Readonly<{ mode: ExecutionMode; userId: string; jobId: string }>,
  dependencies: ExecutorDependencies,
): Promise<ExecutorResponse> {
  const now = dependencies.now ?? performance.now.bind(performance);
  const totalStarted = now();
  const stats: PartialExecutionStats = {};
  const leaseOwner = dependencies.createLeaseOwner?.() ?? randomUUID();
  const overallController = new AbortController();
  const overallTimer = setTimeout(
    () => overallController.abort(new Error("OVERALL_DEADLINE")),
    EXECUTOR_TIMING.overallDeadlineMs,
  );
  let checkingCancellation = false;
  const cancellationTimer = dependencies.isCancelled ? setInterval(() => {
    if (checkingCancellation) return;
    checkingCancellation = true;
    void dependencies.isCancelled!(input.jobId).then((cancelled) => {
      if (cancelled) overallController.abort(new Error("CANCELLED"));
    }).catch(() => undefined).finally(() => { checkingCancellation = false; });
  }, 1_000) : undefined;
  const stopTimers = () => { clearTimeout(overallTimer); clearInterval(cancellationTimer); };

  let claim: Awaited<ReturnType<ExecutorDependencies["claim"]>>;
  try {
    claim = await dependencies.claim({ ...input, leaseOwner });
  } catch (error) {
    stopTimers();
    return {
      status: 500,
      body: {
        ...safeTranscriptionError("TRANSCRIPTION_CLAIM_FAILED", "claim", error),
        stats: { totalMs: duration(now, totalStarted) },
      },
    };
  }
  if (claim.error || !claim.data) {
    stopTimers();
    return {
      status: 500,
      body: {
        ...safeTranscriptionError("TRANSCRIPTION_CLAIM_FAILED", "claim", claim.error),
        stats: { totalMs: duration(now, totalStarted) },
      },
    };
  }
  if (claim.data.outcome_code !== "CLAIMED") {
    stopTimers();
    if (["AUDIO_TYPE_INVALID", "AUDIO_SIZE_INVALID", "AUDIO_TOO_LARGE", "MEDIA_MISMATCH"].includes(claim.data.outcome_code)) {
      await dependencies.rejectUpload?.(input.userId, input.jobId, claim.data.outcome_code);
    }
    return claimResponse(claim.data) ?? {
      status: 500,
      body: {
        ...safeTranscriptionError("TRANSCRIPTION_CLAIM_FAILED", "claim", null),
        stats: { totalMs: duration(now, totalStarted) },
      },
    };
  }

  const path = claim.data.claimed_audio_path;
  const expectedBytes = claim.data.claimed_expected_audio_bytes;
  const model = claim.data.claimed_model;
  if (isAllowedModel(model)) stats.model = model;
  if (!path || !Number.isSafeInteger(expectedBytes) || !isAllowedModel(model)) {
    stopTimers();
    return persistFailure(
      input.jobId,
      leaseOwner,
      new ExecutionFailure("PERSISTENCE_FAILED", "claim", null),
      dependencies,
      stats,
      totalStarted,
    );
  }

  try {
    const waitStarted = now();
    while (dependencies.acquireSlot) {
      const slot = await dependencies.acquireSlot(input.jobId, leaseOwner);
      if (slot === "acquired") break;
      if (slot === "cancelled") return { status: 200, body: { status: "cancelled" } };
      if (slot === "lost") return { status: 409, body: { errorCode: "LEASE_LOST" } };
      if (now() - waitStarted >= PROVIDER_RETRY.waitingMs) throw new ExecutionFailure("SLOT_WAIT_TIMEOUT", "claim", null);
      await (dependencies.sleep ?? abortableSleep)(PROVIDER_RETRY.slotPollMs, overallController.signal);
    }
    const downloadStarted = now();
    let audioBlob: Blob;
    let audioBuffer: ArrayBuffer;
    try {
      audioBlob = await dependencies.download(path, overallController.signal);
      audioBuffer = await audioBlob.arrayBuffer();
    } catch (error) {
      stats.downloadMs = duration(now, downloadStarted);
      throw new ExecutionFailure("AUDIO_DOWNLOAD_FAILED", "download", error);
    }
    stats.downloadMs = duration(now, downloadStarted);

    let wav;
    try {
      if (audioBuffer.byteLength > MAX_TRANSCRIPTION_AUDIO_BYTES) throw new ExecutionFailure("AUDIO_TOO_LARGE", "download", null);
      if (audioBuffer.byteLength !== expectedBytes) throw new ExecutionFailure("MEDIA_MISMATCH", "download", null);
      wav = validatePcmWav(audioBuffer, expectedBytes as number);
      if (wav.durationSeconds > MAX_TRANSCRIPTION_SECONDS + DURATION_TOLERANCE_SECONDS) throw new ExecutionFailure("VIDEO_TOO_LONG", "download", null);
      const declared = await dependencies.declaredDuration?.(input.jobId);
      if (declared != null && Math.abs(wav.durationSeconds - declared) > DURATION_TOLERANCE_SECONDS) throw new ExecutionFailure("MEDIA_MISMATCH", "download", null);
    } catch (error) {
      if (error instanceof ExecutionFailure) throw error;
      throw new ExecutionFailure("AUDIO_INVALID", "download", error);
    }

    const geminiStarted = now();
    let providerAttempts = 0;
    let fallbackTried = false;
    let providerStatus: number | undefined;
    let providerResponse: { text: string; finishReason?: string };
    try {
      const retried = await withProviderRetry({
        model, fallbackModel: dependencies.fallbackModel,
        deadline: totalStarted + EXECUTOR_TIMING.overallDeadlineMs,
        signal: overallController.signal, now, sleep: dependencies.sleep, random: dependencies.random,
        onAttempt: (attempt, fallback) => { providerAttempts = attempt; fallbackTried ||= fallback; },
        onRetry: async (attempt) => {
          if (dependencies.progress && !await dependencies.progress(input.jobId, leaseOwner, "retrying", attempt)) throw new Error("LEASE_LOST");
        },
        run: async (attemptModel, timeoutMs) => {
          try {
            const response = await dependencies.generate({
              model: attemptModel,
              audioBase64: Buffer.from(wav.bytes).toString("base64"),
              prompt: buildTranscriptionPrompt(wav.durationSeconds),
              signal: overallController.signal,
              timeoutMs,
            });
            if (response.finishReason && !["STOP", "MAX_TOKENS"].includes(response.finishReason)) throw new ProviderBlockedError("PROVIDER_BLOCKED");
            if (response.finishReason === "MAX_TOKENS") throw new RetryableJsonError("OUTPUT_TRUNCATED");
            try { JSON.parse(response.text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1")); }
            catch { throw new RetryableJsonError("JSON_PARSE"); }
            return response;
          } catch (error) {
            providerStatus = extractSafeUpstreamStatus(error);
            throw error;
          }
        },
      });
      providerResponse = retried.value;
      stats.model = retried.model;
    } catch (error) {
      stats.geminiMs = duration(now, geminiStarted);
      const timedOut = overallController.signal.aborted ||
        (error instanceof Error && /abort|timeout/i.test(error.name));
      throw new ExecutionFailure(
        error instanceof ProviderBudgetError ? "PROVIDER_BUDGET_EXHAUSTED" : error instanceof ProviderBlockedError ? "PROVIDER_BLOCKED" : error instanceof RetryableJsonError ? "RESULT_INVALID" : timedOut ? "PROVIDER_TIMEOUT" : "PROVIDER_FAILED",
        error instanceof RetryableJsonError ? "parse" : "gemini",
        error,
        error instanceof RetryableJsonError ? { reason: error.message } : undefined,
        providerAttempts > 0 && !(error instanceof RetryableJsonError) && !(error instanceof ProviderBlockedError)
          ? { ...(providerStatus === undefined ? {} : { providerStatus }), providerAttempts, fallbackTried }
          : undefined,
      );
    }
    stats.geminiMs = duration(now, geminiStarted);
    if (providerResponse.finishReason === "MAX_TOKENS") {
      throw new ExecutionFailure(
        "RESULT_INVALID",
        "parse",
        null,
        { reason: "OUTPUT_TRUNCATED" },
      );
    }

    const parseStarted = now();
    let result: ValidatedCaptionResult;
    try {
      const numericTimestamps = convertMmSsCaptionTimestamps(providerResponse.text);
      result = validateCaptionResult(numericTimestamps, wav.durationSeconds);
    } catch (error) {
      stats.parseMs = duration(now, parseStarted);
      const code = error instanceof TranscriptionValidationError
        ? error.code
        : "RESULT_INVALID";
      throw new ExecutionFailure(
        code,
        "parse",
        error,
        error instanceof TranscriptionValidationError
          ? {
              reason: error.reason,
              cueIndex: error.cueIndex,
              cueCount: error.cueCount,
              offendingStart: error.offendingStart,
              offendingEnd: error.offendingEnd,
              previousEnd: error.previousEnd,
              audioDurationSeconds: error.audioDurationSeconds,
              maxEnd: error.maxEnd,
              endPastDurationCount: error.endPastDurationCount,
              endsNonDecreasing: error.endsNonDecreasing,
            }
          : undefined,
      );
    }
    stats.parseMs = duration(now, parseStarted);

    const dbStarted = now();
    const metadata = {
      model: stats.model,
      attempt: claim.data.claimed_attempt_count,
      audio: {
        bytes: wav.bytes.byteLength,
        durationSeconds: wav.durationSeconds,
        sampleRate: wav.sampleRate,
        channels: wav.channels,
        bitsPerSample: wav.bitsPerSample,
      },
      timings: {
        downloadMs: stats.downloadMs,
        geminiMs: stats.geminiMs,
        parseMs: stats.parseMs,
      },
    };
    let completed: Awaited<ReturnType<ExecutorDependencies["complete"]>>;
    try {
      if (await dependencies.isCancelled?.(input.jobId)) return { status: 200, body: { status: "cancelled" } };
      completed = await dependencies.complete({
        jobId: input.jobId,
        leaseOwner,
        result,
        metadata,
      });
    } catch (error) {
      stats.dbWriteMs = duration(now, dbStarted);
      throw new ExecutionFailure("PERSISTENCE_FAILED", "db_write", error);
    }
    stats.dbWriteMs = duration(now, dbStarted);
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

    let alignmentEnqueued = false;
    let alignmentStart = false;
    if (
      completed.data.outcome_code === "COMPLETED" &&
      dependencies.alignment &&
      completed.data.cleanup_audio_path &&
      wav.durationSeconds <= dependencies.alignment.maxAudioSec
    ) {
      try {
        const enqueued = await dependencies.alignment.enqueue({
          jobId: input.jobId,
          userId: input.userId,
          wordSnapshot: buildWordSnapshot(result.captions),
          durationSeconds: wav.durationSeconds,
        });
        alignmentEnqueued = enqueued.enqueued;
        alignmentStart = enqueued.enqueued && enqueued.shouldStart;
      } catch {
        alignmentEnqueued = false;
      }
    }

    const cleanup = alignmentEnqueued
      ? { cleanupPending: true, cleanupMs: 0 }
      : await cleanupNow(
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
        ...(alignmentEnqueued ? { alignmentEnqueued: true, alignmentStart } : {}),
        stats: {
          model: stats.model,
          downloadMs: stats.downloadMs,
          geminiMs: stats.geminiMs,
          parseMs: stats.parseMs,
          dbWriteMs: stats.dbWriteMs,
          cleanupMs: cleanup.cleanupMs,
          totalMs: duration(now, totalStarted),
        },
      },
    };
  } catch (error) {
    const failure = error instanceof ExecutionFailure
      ? error
      : new ExecutionFailure("PERSISTENCE_FAILED", "db_write", error);
    return persistFailure(
      input.jobId,
      leaseOwner,
      failure,
      dependencies,
      stats,
      totalStarted,
    );
  } finally {
    stopTimers();
    try { await dependencies.releaseSlot?.(input.jobId, leaseOwner); } catch { /* lease expiry is the durable fallback */ }
  }
}
