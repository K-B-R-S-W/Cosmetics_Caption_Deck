import {
  ALL_FORMATS,
  AudioSampleSink,
  BlobSource,
  Input,
} from "mediabunny";

import { createClient } from "@/lib/supabase/client";
import type { RenderCaption } from "@/lib/renderer/canvasRenderer";

const OUTPUT_SAMPLE_RATE = 16_000;
const POLL_INTERVAL_MS = 3_000;
const POLL_TIMEOUT_MS = 240_000;

export type TranscriptionProgress = "uploading" | "transcribing";
export type TerminalTranscriptionStatus = "completed" | "failed" | "timed_out";

export type TranscriptionResult =
  | Readonly<{
      status: "completed";
      jobId: string;
      captions: readonly RenderCaption[];
    }>
  | Readonly<{
      status: "failed" | "timed_out";
      jobId: string;
      retryAvailable: boolean;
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
  status: string;
  result_document?: unknown;
  retryAvailable?: unknown;
}>;

type FetchLike = typeof fetch;

export type TranscriptionClientDependencies = Readonly<{
  fetch?: FetchLike;
  extractAudio?: (video: File) => Promise<Blob>;
  uploadAudio?: (reservation: Reservation, audio: Blob) => Promise<void>;
  createIdempotencyKey?: () => string;
  sleep?: (milliseconds: number) => Promise<void>;
  now?: () => number;
  pollIntervalMs?: number;
  pollTimeoutMs?: number;
}>;

export class TranscriptionClientError extends Error {
  constructor(readonly code: "AUDIO_EXTRACTION_FAILED" | "RESERVATION_FAILED" | "UPLOAD_FAILED" | "STATUS_FAILED" | "RESULT_INVALID") {
    super(code);
    this.name = "TranscriptionClientError";
  }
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

function parseCaptions(value: unknown): readonly RenderCaption[] | null {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.captions)) {
    return null;
  }

  const captions: RenderCaption[] = [];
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
    captions.push({ s, e, t });
  }
  return captions;
}

function parseJobStatus(value: unknown): JobStatus | null {
  if (!isRecord(value) || !isRecord(value.job) || typeof value.job.status !== "string") {
    return null;
  }
  return value.job as JobStatus;
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

async function uploadAudio(reservation: Reservation, audio: Blob): Promise<void> {
  const { error } = await createClient().storage
    .from(reservation.bucket)
    .uploadToSignedUrl(
      reservation.objectPath,
      reservation.uploadToken,
      audio,
      { contentType: "audio/wav" },
    );
  if (error) throw new TranscriptionClientError("UPLOAD_FAILED");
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

export async function extractPcmWav(video: File): Promise<Blob> {
  try {
    const input = new Input({ source: new BlobSource(video), formats: ALL_FORMATS });
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new TranscriptionClientError("AUDIO_EXTRACTION_FAILED");

    const mediaDuration = await input.computeDuration();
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
    return encodePcm16Wav(resampleMono(joined, sourceRate));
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
  const interval = dependencies.pollIntervalMs ?? POLL_INTERVAL_MS;
  const timeout = dependencies.pollTimeoutMs ?? POLL_TIMEOUT_MS;
  const startedAt = now();

  while (now() - startedAt < timeout) {
    let response: Response | null = null;
    try {
      response = await request(`/api/transcription/jobs/${encodeURIComponent(jobId)}`, {
        method: "GET",
        cache: "no-store",
      });
    } catch {
      // A transient client/network failure is not a job failure. Poll again.
    }

    if (response?.ok) {
      const job = parseJobStatus(await readJson(response));
      if (!job) throw new TranscriptionClientError("STATUS_FAILED");
      if (job.status === "completed") {
        const captions = parseCaptions(job.result_document);
        if (!captions) throw new TranscriptionClientError("RESULT_INVALID");
        return { status: "completed", jobId, captions };
      }
      if (job.status === "failed" || job.status === "timed_out") {
        // The retry POST and first status GET are intentionally concurrent. A
        // first-attempt terminal row is stale until the retry RPC clears its
        // server-computed retry flag and moves the job back to processing.
        if (mode === "retry" && job.retryAvailable === true) {
          await wait(interval);
          continue;
        }
        return {
          status: job.status,
          jobId,
          retryAvailable: job.retryAvailable === true,
        };
      }
    } else if (response && [401, 403, 404].includes(response.status)) {
      throw new TranscriptionClientError("STATUS_FAILED");
    }

    await wait(interval);
  }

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
  ).catch(() => null);

  try {
    return await pollJob(jobId, mode, dependencies);
  } finally {
    controller.abort();
    void finalize;
  }
}

export async function transcribeVideo(
  input: Readonly<{
    video: File;
    projectId: string;
    onProgress?: (progress: TranscriptionProgress) => void;
  }>,
  dependencies: TranscriptionClientDependencies = {},
): Promise<TranscriptionResult> {
  input.onProgress?.("uploading");
  const extract = dependencies.extractAudio ?? extractPcmWav;
  let audio: Blob;
  try {
    audio = await extract(input.video);
  } catch (error) {
    if (error instanceof TranscriptionClientError) throw error;
    throw new TranscriptionClientError("AUDIO_EXTRACTION_FAILED");
  }

  const request = dependencies.fetch ?? fetch;
  let response: Response;
  try {
    response = await request("/api/transcription/reservations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId: input.projectId,
        expectedAudioBytes: audio.size,
        idempotencyKey: dependencies.createIdempotencyKey?.() ?? crypto.randomUUID(),
      }),
    });
  } catch {
    throw new TranscriptionClientError("RESERVATION_FAILED");
  }
  const reservation = response.ok ? parseReservation(await readJson(response)) : null;
  if (response.status !== 201 || !reservation) {
    throw new TranscriptionClientError("RESERVATION_FAILED");
  }

  try {
    await (dependencies.uploadAudio ?? uploadAudio)(reservation, audio);
  } catch (error) {
    if (error instanceof TranscriptionClientError) throw error;
    throw new TranscriptionClientError("UPLOAD_FAILED");
  }

  input.onProgress?.("transcribing");
  return finalizeAndPoll(reservation.jobId, "initial", dependencies);
}

export async function retryTranscription(
  jobId: string,
  dependencies: TranscriptionClientDependencies = {},
): Promise<TranscriptionResult> {
  return finalizeAndPoll(jobId, "retry", dependencies);
}
