import {
  ALL_FORMATS,
  AudioSampleSink,
  BlobSource,
  Input,
} from "mediabunny";

import { createClient } from "@/lib/supabase/client";
import type { TranscriptionCaption } from "@/lib/captions/document";
import { MAX_TRANSCRIPTION_AUDIO_BYTES, sourceLimitCode, MEDIA_LIMIT_MESSAGES, type MediaLimitCode } from "./audioLimits";
import { EXECUTOR_TIMING } from "./executorTiming";
import { resolveTranscribedWords } from "./wordTiming";

const OUTPUT_SAMPLE_RATE = 16_000;
const VISIBLE_POLL_INTERVAL_MS = 2_000;
const MAX_POLL_INTERVAL_MS = 10_000;
const POLL_BACKOFF_AFTER_RESULTS = 3;
/** Longer than the server's 300 s platform ceiling plus a 30 s response tail. */
export const POLL_TIMEOUT_MS =
  EXECUTOR_TIMING.maxDurationSeconds * 1_000 + 30_000;
const IDEMPOTENCY_STORAGE_PREFIX = "captiondeck:transcription:idempotency:";
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const GENERIC_TRANSCRIPTION_ERROR_MESSAGE =
  "Transcription could not be completed. Your video and existing captions are unchanged.";

const RESERVATION_ERROR_MESSAGES = {
  OWN_KEY_UNAVAILABLE: "Your own API key is unavailable. Update it in Settings. No shared-key fallback was used.",
  ACTIVE_JOB_EXISTS:
    "A transcription is already running for your account. Wait for it to finish, then try again.",
  RESERVATION_RATE_LIMITED:
    "Too many transcription requests were made recently. Wait a minute, then try again.",
  DAILY_QUOTA_EXCEEDED:
    "Your daily transcription quota has been reached. Try again after the quota resets.",
  STORAGE_BUDGET_EXCEEDED:
    "CaptionDeck's temporary audio storage is full. Try again later.",
  AUDIO_TOO_LARGE:
    "This video's extracted audio is too large to transcribe. Choose a shorter video.",
} as const;

type ReservationErrorCode = keyof typeof RESERVATION_ERROR_MESSAGES;
type ReservationDiagnosticCode = ReservationErrorCode | "IDEMPOTENCY_CONFLICT";
type FailureStep = "extract" | "reserve" | "upload" | "finalize" | "poll";
type SessionStorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type UploadClientLike = Readonly<{
  storage: {
    from: (bucket: string) => {
      uploadToSignedUrl: (
        path: string,
        token: string,
        audio: Blob,
        options: { contentType: "audio/wav" },
      ) => PromiseLike<{ error: unknown }>;
    };
  };
}>;

export type TranscriptionProgress = "uploading" | "transcribing" | "waiting" | "retrying";
export type TerminalTranscriptionStatus = "completed" | "failed" | "timed_out";

export type TranscriptionResult =
  | Readonly<{
      status: "completed";
      jobId: string;
      captions: readonly TranscriptionCaption[];
    }>
  | Readonly<{
      status: "failed" | "timed_out" | "cancelled";
      jobId: string;
      retryAvailable: boolean;
      errorCode?: string;
    }>
  | Readonly<{
      status: "poll_timeout";
      jobId: string;
      retryAvailable: false;
    }>;

type Reservation = Readonly<{
  jobId: string;
  bucket: string;
  objectPath: string;
  uploadToken: string;
}>;

type JobStatus = Readonly<{
  id?: unknown;
  status: string;
  result_document?: unknown;
  retryAvailable?: unknown;
  provider_attempt?: number;
  error_code?: string;
}>;

type FetchLike = typeof fetch;

export type TranscriptionClientDependencies = Readonly<{
  readDuration?: (video: File) => Promise<number>;
  onProgress?: (progress: TranscriptionProgress, attempt?: number) => void;
  onJob?: (jobId: string) => void;
  signal?: AbortSignal;
  fetch?: FetchLike;
  extractAudio?: (video: File) => Promise<Blob>;
  uploadAudio?: (reservation: Reservation, audio: Blob) => Promise<void>;
  createIdempotencyKey?: () => string;
  sleep?: (milliseconds: number) => Promise<void>;
  now?: () => number;
  pollIntervalMs?: number;
  pollTimeoutMs?: number;
  getVisibilityState?: () => DocumentVisibilityState;
  sessionStorage?: SessionStorageLike | null;
  logFailure?: (step: FailureStep, code: string) => void;
  createUploadClient?: () => UploadClientLike;
}>;

export class TranscriptionClientError extends Error {
  constructor(
    readonly code: MediaLimitCode | "AUDIO_EXTRACTION_FAILED" | "AUDIO_TOO_LARGE" | "RESERVATION_FAILED" | "UPLOAD_FAILED" | "STATUS_FAILED" | "RESULT_INVALID",
    readonly reservationErrorCode?: ReservationErrorCode,
    readonly failureLogged = false,
  ) {
    super(code);
    this.name = "TranscriptionClientError";
  }
}

export function getTranscriptionErrorMessage(error: unknown): string {
  if (error instanceof TranscriptionClientError && Object.hasOwn(MEDIA_LIMIT_MESSAGES, error.code)) return MEDIA_LIMIT_MESSAGES[error.code as MediaLimitCode];
  if (
    error instanceof TranscriptionClientError &&
    error.code === "AUDIO_TOO_LARGE"
  ) {
    return RESERVATION_ERROR_MESSAGES.AUDIO_TOO_LARGE;
  }
  if (
    error instanceof TranscriptionClientError &&
    error.reservationErrorCode
  ) {
    return RESERVATION_ERROR_MESSAGES[error.reservationErrorCode];
  }
  return GENERIC_TRANSCRIPTION_ERROR_MESSAGE;
}

export function getTranscriptionFailureMessage(code?: string): string {
  if (code === "OWN_KEY_REJECTED") return "Your key was rejected, please update it in Settings. No shared-key fallback was used.";
  if (code === "OWN_KEY_FAILED") return "Transcription using your own key failed. Check your Google project and key settings. No shared-key fallback was used.";
  if (code && Object.hasOwn(MEDIA_LIMIT_MESSAGES, code)) return MEDIA_LIMIT_MESSAGES[code as MediaLimitCode];
  if (code === "AUDIO_TOO_LARGE") return RESERVATION_ERROR_MESSAGES.AUDIO_TOO_LARGE;
  if (code === "SLOT_WAIT_TIMEOUT") return "Transcription is busy. Try again when a slot is available.";
  if (code === "RESULT_INVALID") return "The transcription response was incomplete. Please try again.";
  if (code === "PROVIDER_BLOCKED") return "The transcription service could not process this audio.";
  if (code?.startsWith("PROVIDER_")) return "The transcription service is temporarily unavailable. Please try again.";
  return GENERIC_TRANSCRIPTION_ERROR_MESSAGE;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const value: unknown = await response.json();
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

function parseReservation(value: unknown): Reservation | null {
  if (!isRecord(value)) return null;
  const { jobId, bucket, objectPath, uploadToken } = value;
  return typeof jobId === "string" &&
      typeof bucket === "string" &&
      typeof objectPath === "string" &&
      typeof uploadToken === "string"
    ? { jobId, bucket, objectPath, uploadToken }
    : null;
}

function parseReservationDiagnosticCode(
  value: unknown,
): ReservationDiagnosticCode | undefined {
  if (!isRecord(value) || typeof value.errorCode !== "string") return undefined;
  if (value.errorCode === "IDEMPOTENCY_CONFLICT") return value.errorCode;
  return Object.hasOwn(RESERVATION_ERROR_MESSAGES, value.errorCode)
    ? value.errorCode as ReservationDiagnosticCode
    : undefined;
}

function defaultFailureLogger(
  step: FailureStep,
  code: string,
): void {
  console.warn(`[captiondeck-transcription] ${step}:${code}`);
}

function logFailure(
  dependencies: TranscriptionClientDependencies,
  step: FailureStep,
  code: string,
): void {
  const logger = dependencies.logFailure ?? defaultFailureLogger;
  logger(step, code);
}

function browserSessionStorage(): SessionStorageLike | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

function idempotencyStorageKey(projectId: string, video: File): string {
  return `${IDEMPOTENCY_STORAGE_PREFIX}${projectId}:${encodeURIComponent(video.name)}:${video.size}:${video.lastModified}`;
}

function getOrCreateIdempotencyKey(
  input: Pick<Parameters<typeof transcribeVideo>[0], "projectId" | "video">,
  dependencies: TranscriptionClientDependencies,
): { key: string; storage: SessionStorageLike | null; storageKey: string } {
  const storage = dependencies.sessionStorage === undefined
    ? browserSessionStorage()
    : dependencies.sessionStorage;
  const storageKey = idempotencyStorageKey(input.projectId, input.video);
  try {
    const existing = storage?.getItem(storageKey);
    if (existing && UUID_PATTERN.test(existing)) {
      return { key: existing, storage, storageKey };
    }
    if (existing) storage?.removeItem(storageKey);
  } catch {
    // Storage may be blocked; fall back to an in-memory key for this attempt.
  }

  const key = dependencies.createIdempotencyKey?.() ?? crypto.randomUUID();
  try {
    storage?.setItem(storageKey, key);
  } catch {
    // A blocked sessionStorage must not prevent transcription.
  }
  return { key, storage, storageKey };
}

function replaceIdempotencyKey(
  current: ReturnType<typeof getOrCreateIdempotencyKey>,
  dependencies: TranscriptionClientDependencies,
): ReturnType<typeof getOrCreateIdempotencyKey> {
  clearIdempotencyKey(current.storage, current.storageKey);
  const key = dependencies.createIdempotencyKey?.() ?? crypto.randomUUID();
  try {
    current.storage?.setItem(current.storageKey, key);
  } catch {
    // A blocked sessionStorage must not prevent the one-time conflict retry.
  }
  return { ...current, key };
}

function clearIdempotencyKey(
  storage: SessionStorageLike | null,
  storageKey: string,
): void {
  try {
    storage?.removeItem(storageKey);
  } catch {
    // Best-effort cleanup when sessionStorage becomes unavailable.
  }
}

function parseCaptions(value: unknown): readonly TranscriptionCaption[] | null {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.captions)) {
    return null;
  }

  const captions: TranscriptionCaption[] = [];
  for (const cue of value.captions) {
    if (!isRecord(cue)) return null;
    const { s, e, t } = cue;
    if (
      typeof s !== "number" || !Number.isFinite(s) ||
      typeof e !== "number" || !Number.isFinite(e) ||
      typeof t !== "string"
    ) {
      return null;
    }
    captions.push({ s, e, t, ...resolveTranscribedWords(t, s, e, cue.timingSource === "model" ? cue.words : undefined) });
  }
  return captions;
}

function parseJobStatus(value: unknown): JobStatus | null {
  if (!isRecord(value) || !isRecord(value.job) || typeof value.job.status !== "string") {
    return null;
  }
  return value.job as JobStatus;
}

function parseLatestJobStatus(value: unknown): JobStatus | null | undefined {
  if (!isRecord(value) || !("job" in value)) return undefined;
  if (value.job === null) return null;
  return parseJobStatus(value);
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

function browserVisibilityState(): DocumentVisibilityState {
  return typeof document === "undefined" ? "visible" : document.visibilityState;
}

export function getTranscriptionPollDelay(
  nonTerminalResults: number,
  visibilityState: DocumentVisibilityState,
): number {
  if (visibilityState !== "visible") return MAX_POLL_INTERVAL_MS;
  if (nonTerminalResults <= POLL_BACKOFF_AFTER_RESULTS) {
    return VISIBLE_POLL_INTERVAL_MS;
  }
  return Math.min(
    MAX_POLL_INTERVAL_MS,
    VISIBLE_POLL_INTERVAL_MS * (nonTerminalResults - POLL_BACKOFF_AFTER_RESULTS + 1),
  );
}

function uploadFailureCode(error: unknown): string {
  let rawName: unknown;
  let rawStatusCode: unknown;
  try {
    rawName = error && typeof error === "object"
      ? (error as { name?: unknown }).name
      : undefined;
    rawStatusCode = error && typeof error === "object"
      ? (error as { statusCode?: unknown }).statusCode
      : undefined;
  } catch {
    rawName = undefined;
    rawStatusCode = undefined;
  }
  const name = typeof rawName === "string" && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(rawName)
    ? rawName
    : "Error";
  const statusCode = typeof rawStatusCode === "number" &&
      Number.isInteger(rawStatusCode) &&
      rawStatusCode >= 100 &&
      rawStatusCode <= 599
    ? rawStatusCode
    : undefined;
  return statusCode === undefined ? name : `${name}:${statusCode}`;
}

async function uploadAudio(
  reservation: Reservation,
  audio: Blob,
  dependencies: TranscriptionClientDependencies,
): Promise<void> {
  let client: UploadClientLike;
  try {
    client = dependencies.createUploadClient
      ? dependencies.createUploadClient()
      : createClient() as unknown as UploadClientLike;
  } catch {
    logFailure(dependencies, "upload", "SUPABASE_CLIENT_UNAVAILABLE");
    throw new TranscriptionClientError(
      "UPLOAD_FAILED",
      undefined,
      true,
    );
  }

  try {
    const { error } = await client.storage
      .from(reservation.bucket)
      .uploadToSignedUrl(
        reservation.objectPath,
        reservation.uploadToken,
        audio,
        { contentType: "audio/wav" },
      );
    if (error) {
      logFailure(
        dependencies,
        "upload",
        uploadFailureCode(error),
      );
      throw new TranscriptionClientError(
        "UPLOAD_FAILED",
        undefined,
        true,
      );
    }
  } catch (error) {
    if (error instanceof TranscriptionClientError && error.failureLogged) {
      throw error;
    }
    logFailure(
      dependencies,
      "upload",
      uploadFailureCode(error),
    );
    throw new TranscriptionClientError(
      "UPLOAD_FAILED",
      undefined,
      true,
    );
  }
}

function encodePcm16Wav(samples: Float32Array): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeAscii = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) {
      view.setUint8(offset + index, value.charCodeAt(index));
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, OUTPUT_SAMPLE_RATE, true);
  view.setUint32(28, OUTPUT_SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, samples.length * 2, true);

  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index]));
    view.setInt16(
      44 + index * 2,
      sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff),
      true,
    );
  }
  return new Blob([buffer], { type: "audio/wav" });
}

function resampleMono(samples: Float32Array, sourceRate: number): Float32Array {
  if (sourceRate === OUTPUT_SAMPLE_RATE) return samples;
  const outputLength = Math.max(
    1,
    Math.round(samples.length * OUTPUT_SAMPLE_RATE / sourceRate),
  );
  const output = new Float32Array(outputLength);
  const ratio = sourceRate / OUTPUT_SAMPLE_RATE;
  for (let index = 0; index < outputLength; index += 1) {
    const sourcePosition = index * ratio;
    const left = Math.min(samples.length - 1, Math.floor(sourcePosition));
    const right = Math.min(samples.length - 1, left + 1);
    const fraction = sourcePosition - left;
    output[index] = samples[left] + (samples[right] - samples[left]) * fraction;
  }
  return output;
}

function assertAudioWithinLimit(audio: Blob): void {
  if (audio.size > MAX_TRANSCRIPTION_AUDIO_BYTES) {
    throw new TranscriptionClientError("AUDIO_TOO_LARGE");
  }
}

export async function extractPcmWav(video: File): Promise<Blob> {
  try {
    const input = new Input({ source: new BlobSource(video), formats: ALL_FORMATS });
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new TranscriptionClientError("AUDIO_EXTRACTION_FAILED");

    const mediaDuration = await input.computeDuration();
    const limit = sourceLimitCode({ sourceBytes: video.size, sourceType: video.type, durationSeconds: mediaDuration });
    if (limit) throw new TranscriptionClientError(limit);
    const chunks: Array<{ startFrame: number; samples: Float32Array }> = [];
    let sourceRate: number | null = null;
    let lastFrame = 0;
    for await (const sample of new AudioSampleSink(track).samples()) {
      try {
        if (sourceRate === null) sourceRate = sample.sampleRate;
        if (sample.sampleRate !== sourceRate || sample.numberOfChannels < 1) {
          throw new TranscriptionClientError("AUDIO_EXTRACTION_FAILED");
        }
        const mono = new Float32Array(sample.numberOfFrames);
        const channel = new Float32Array(sample.numberOfFrames);
        for (let channelIndex = 0; channelIndex < sample.numberOfChannels; channelIndex += 1) {
          sample.copyTo(channel, { planeIndex: channelIndex, format: "f32-planar" });
          for (let frame = 0; frame < mono.length; frame += 1) {
            mono[frame] += channel[frame] / sample.numberOfChannels;
          }
        }
        const rawStartFrame = Math.round(sample.timestamp * sourceRate);
        const sourceOffset = Math.max(0, -rawStartFrame);
        const startFrame = Math.max(0, rawStartFrame);
        const positioned = sourceOffset > 0 ? mono.subarray(sourceOffset) : mono;
        chunks.push({ startFrame, samples: positioned });
        lastFrame = Math.max(lastFrame, startFrame + positioned.length);
      } finally {
        sample.close();
      }
    }
    if (!sourceRate || lastFrame === 0) {
      throw new TranscriptionClientError("AUDIO_EXTRACTION_FAILED");
    }

    const durationFrames = Number.isFinite(mediaDuration) && mediaDuration > 0
      ? Math.round(mediaDuration * sourceRate)
      : 0;
    const joined = new Float32Array(Math.max(lastFrame, durationFrames));
    for (const chunk of chunks) {
      joined.set(chunk.samples, chunk.startFrame);
    }
    const audio = encodePcm16Wav(resampleMono(joined, sourceRate));
    assertAudioWithinLimit(audio);
    return audio;
  } catch (error) {
    if (error instanceof TranscriptionClientError) throw error;
    throw new TranscriptionClientError("AUDIO_EXTRACTION_FAILED");
  }
}

async function pollJob(
  jobId: string,
  mode: "initial" | "retry",
  dependencies: TranscriptionClientDependencies,
): Promise<TranscriptionResult> {
  const request = dependencies.fetch ?? fetch;
  const wait = dependencies.sleep ?? sleep;
  const now = dependencies.now ?? Date.now;
  const timeout = dependencies.pollTimeoutMs ?? POLL_TIMEOUT_MS;
  const getVisibilityState = dependencies.getVisibilityState ?? browserVisibilityState;
  const startedAt = now();
  let loggedNetworkFailure = false;
  let nonTerminalResults = 0;
  let previousProgress: TranscriptionProgress = "transcribing";

  const waitForNextPoll = async () => {
    nonTerminalResults += 1;
    const delay = dependencies.pollIntervalMs ?? getTranscriptionPollDelay(
      nonTerminalResults,
      getVisibilityState(),
    );
    await wait(delay);
  };

  while (now() - startedAt < timeout) {
    dependencies.signal?.throwIfAborted();
    let response: Response | null = null;
    try {
      response = await request(`/api/transcription/jobs/${encodeURIComponent(jobId)}`, {
        method: "GET",
        cache: "no-store",
      });
    } catch {
      // A transient client/network failure is not a job failure. Poll again.
      if (!loggedNetworkFailure) {
        logFailure(dependencies, "poll", "REQUEST_FAILED");
        loggedNetworkFailure = true;
      }
    }

    if (response?.ok) {
      const job = parseJobStatus(await readJson(response));
      if (!job) {
        logFailure(dependencies, "poll", "INVALID_RESPONSE");
        throw new TranscriptionClientError("STATUS_FAILED");
      }
      dependencies.onJob?.(jobId);
      const progress = job.status === "waiting" ? "waiting" : job.status === "retrying" ? "retrying" : "transcribing";
      if (progress !== previousProgress || progress === "retrying") dependencies.onProgress?.(progress, job.provider_attempt);
      previousProgress = progress;
      if (job.status === "cancelled" || job.status === "expired") return { status: "cancelled", jobId, retryAvailable: false };
      if (job.status === "completed") {
        const captions = parseCaptions(job.result_document);
        if (!captions) {
          logFailure(dependencies, "poll", "RESULT_INVALID");
          throw new TranscriptionClientError("RESULT_INVALID");
        }
        return { status: "completed", jobId, captions };
      }
      if (job.status === "failed" || job.status === "timed_out") {
        // The retry POST and first status GET are intentionally concurrent. A
        // first-attempt terminal row is stale until the retry RPC clears its
        // server-computed retry flag and moves the job back to processing.
        if (mode === "retry" && job.retryAvailable === true) {
          await waitForNextPoll();
          continue;
        }
        logFailure(
          dependencies,
          "poll",
          job.status === "failed" ? "JOB_FAILED" : "JOB_TIMED_OUT",
        );
        return {
          status: job.status,
          jobId,
          retryAvailable: job.retryAvailable === true,
          ...(job.error_code ? { errorCode: job.error_code } : {}),
        };
      }
    } else if (response && [401, 403, 404].includes(response.status)) {
      logFailure(dependencies, "poll", `HTTP_${response.status}`);
      throw new TranscriptionClientError("STATUS_FAILED");
    }

    await waitForNextPoll();
  }

  logFailure(dependencies, "poll", "TIMEOUT");
  return { status: "poll_timeout", jobId, retryAvailable: false };
}

async function finalizeAndPoll(
  jobId: string,
  mode: "initial" | "retry",
  dependencies: TranscriptionClientDependencies,
): Promise<TranscriptionResult> {
  const request = dependencies.fetch ?? fetch;
  const suffix = mode === "retry" ? "retry" : "finalize";
  const controller = new AbortController();
  const finalize = request(
    `/api/transcription/jobs/${encodeURIComponent(jobId)}/${suffix}`,
    { method: "POST", signal: controller.signal },
  ).then((response) => {
    if (!response.ok) {
      logFailure(dependencies, "finalize", `HTTP_${response.status}`);
    }
    return response;
  }).catch(() => {
    if (!controller.signal.aborted) {
      logFailure(dependencies, "finalize", "REQUEST_FAILED");
    }
    return null;
  });

  try {
    return await pollJob(jobId, mode, dependencies);
  } finally {
    controller.abort();
    void finalize;
  }
}

export async function resumeLatestTranscription(
  projectId: string,
  dependencies: TranscriptionClientDependencies = {},
): Promise<TranscriptionResult | null> {
  const request = dependencies.fetch ?? fetch;
  const response = await request(
    `/api/transcription/projects/${encodeURIComponent(projectId)}/latest-job`,
    { method: "GET", cache: "no-store" },
  ).catch(() => null);
  if (!response?.ok) {
    logFailure(dependencies, "poll", response ? `HTTP_${response.status}` : "REQUEST_FAILED");
    throw new TranscriptionClientError("STATUS_FAILED");
  }
  const job = parseLatestJobStatus(await readJson(response));
  if (job === undefined) {
    logFailure(dependencies, "poll", "INVALID_RESPONSE");
    throw new TranscriptionClientError("STATUS_FAILED");
  }
  if (job === null) return null;
  if (typeof job.id !== "string" || !UUID_PATTERN.test(job.id)) {
    logFailure(dependencies, "poll", "INVALID_RESPONSE");
    throw new TranscriptionClientError("STATUS_FAILED");
  }
  if (job.status === "completed") {
    const captions = parseCaptions(job.result_document);
    if (!captions) throw new TranscriptionClientError("RESULT_INVALID");
    return { status: "completed", jobId: job.id, captions };
  }
  if (job.status === "failed" || job.status === "timed_out") {
    return {
      status: job.status,
      jobId: job.id,
      retryAvailable: job.retryAvailable === true,
      ...(job.error_code ? { errorCode: job.error_code } : {}),
    };
  }
  if (job.status === "cancelled") return { status: "cancelled", jobId: job.id, retryAvailable: false };
  if (["reserved", "uploading", "queued", "processing", "waiting", "retrying"].includes(job.status)) {
    return pollJob(job.id, "initial", dependencies);
  }
  logFailure(dependencies, "poll", "INVALID_RESPONSE");
  throw new TranscriptionClientError("STATUS_FAILED");
}

export async function transcribeVideo(
  input: Readonly<{
    video: File;
    projectId: string;
    onProgress?: (progress: TranscriptionProgress) => void;
  }>,
  dependencies: TranscriptionClientDependencies = {},
): Promise<TranscriptionResult> {
  dependencies = { ...dependencies, onProgress: dependencies.onProgress ?? input.onProgress };
  const preliminary = sourceLimitCode({ sourceBytes: input.video.size, sourceType: input.video.type, durationSeconds: 1 });
  if (preliminary) throw new TranscriptionClientError(preliminary);
  let durationSeconds: number;
  try { durationSeconds = await (dependencies.readDuration ?? readVideoDuration)(input.video); }
  catch { throw new TranscriptionClientError("AUDIO_EXTRACTION_FAILED"); }
  const limit = sourceLimitCode({ sourceBytes: input.video.size, sourceType: input.video.type, durationSeconds });
  if (limit) throw new TranscriptionClientError(limit);
  dependencies.signal?.throwIfAborted();
  input.onProgress?.("uploading");
  const extract = dependencies.extractAudio ?? extractPcmWav;
  let audio: Blob;
  try {
    audio = await extract(input.video);
    assertAudioWithinLimit(audio);
  } catch (error) {
    const code = error instanceof TranscriptionClientError &&
        error.code === "AUDIO_TOO_LARGE"
      ? "AUDIO_TOO_LARGE"
      : "AUDIO_EXTRACTION_FAILED";
    logFailure(dependencies, "extract", code);
    if (error instanceof TranscriptionClientError) throw error;
    throw new TranscriptionClientError("AUDIO_EXTRACTION_FAILED");
  }

  const request = dependencies.fetch ?? fetch;
  let idempotency = getOrCreateIdempotencyKey(input, dependencies);
  const reserve = async () => {
    try {
      const response = await request("/api/transcription/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: input.projectId,
          expectedAudioBytes: audio.size,
          idempotencyKey: idempotency.key,
          source: { sourceBytes: input.video.size, sourceType: input.video.type, durationSeconds },
        }),
      });
      const body = await readJson(response);
      return { response, body, reservation: parseReservation(body) };
    } catch {
      logFailure(dependencies, "reserve", "REQUEST_FAILED");
      throw new TranscriptionClientError("RESERVATION_FAILED");
    }
  };

  let reserved = await reserve();
  let reservationCode = parseReservationDiagnosticCode(reserved.body);
  if (
    reserved.response.status === 409 &&
    reservationCode !== "ACTIVE_JOB_EXISTS"
  ) {
    logFailure(
      dependencies,
      "reserve",
      reservationCode ?? "HTTP_409",
    );
    idempotency = replaceIdempotencyKey(idempotency, dependencies);
    reserved = await reserve();
    reservationCode = parseReservationDiagnosticCode(reserved.body);
    if (reserved.response.status !== 201 || !reserved.reservation) {
      logFailure(
        dependencies,
        "reserve",
        reservationCode ?? `HTTP_${reserved.response.status}`,
      );
      throw new TranscriptionClientError("RESERVATION_FAILED");
    }
  }

  const reservation = reserved.response.status === 201
    ? reserved.reservation
    : null;
  if (!reservation) {
    if (typeof reserved.body?.errorCode === "string" && Object.hasOwn(MEDIA_LIMIT_MESSAGES, reserved.body.errorCode)) throw new TranscriptionClientError(reserved.body.errorCode as MediaLimitCode);
    logFailure(
      dependencies,
      "reserve",
      reservationCode ?? `HTTP_${reserved.response.status}`,
    );
    throw new TranscriptionClientError(
      "RESERVATION_FAILED",
      reservationCode && reservationCode !== "IDEMPOTENCY_CONFLICT"
        ? reservationCode
        : undefined,
    );
  }

  try {
    dependencies.onJob?.(reservation.jobId);
    if (dependencies.signal?.aborted) {
      await cancelTranscription(reservation.jobId, dependencies);
      return { status: "cancelled", jobId: reservation.jobId, retryAvailable: false };
    }
    if (dependencies.uploadAudio) {
      await dependencies.uploadAudio(reservation, audio);
    } else {
      await uploadAudio(reservation, audio, dependencies);
    }
  } catch (error) {
    if (!(error instanceof TranscriptionClientError && error.failureLogged)) {
      logFailure(dependencies, "upload", "UPLOAD_FAILED");
    }
    if (error instanceof TranscriptionClientError) throw error;
    throw new TranscriptionClientError("UPLOAD_FAILED");
  }

  input.onProgress?.("transcribing");
  if (dependencies.signal?.aborted) {
    await cancelTranscription(reservation.jobId, dependencies);
    return { status: "cancelled", jobId: reservation.jobId, retryAvailable: false };
  }
  const result = await finalizeAndPoll(reservation.jobId, "initial", dependencies);
  if (result.status !== "poll_timeout") {
    clearIdempotencyKey(idempotency.storage, idempotency.storageKey);
  }
  return result;
}

export async function retryTranscription(
  jobId: string,
  dependencies: TranscriptionClientDependencies = {},
): Promise<TranscriptionResult> {
  return finalizeAndPoll(jobId, "retry", dependencies);
}

export async function readVideoDuration(video: File): Promise<number> {
  const input = new Input({ source: new BlobSource(video), formats: ALL_FORMATS });
  try { return await input.computeDuration(); } finally { input.dispose(); }
}

export async function cancelTranscription(jobId: string, dependencies: TranscriptionClientDependencies = {}): Promise<string> {
  const response = await (dependencies.fetch ?? fetch)(`/api/transcription/jobs/${encodeURIComponent(jobId)}/cancel`, { method: "POST" });
  const body = await readJson(response);
  const job = body?.job;
  if (!response.ok || !isRecord(job) || typeof job.status !== "string") throw new TranscriptionClientError("STATUS_FAILED");
  return job.status;
}
