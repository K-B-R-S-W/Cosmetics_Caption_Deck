/**
 * Local-only Gemini timestamp experiment.
 *
 * PowerShell:
 *   $env:RUN_TIMESTAMP_EXPERIMENT='1'
 *   $env:EXPERIMENT_VARIANTS='V2,V3,V5' # optional; defaults to all variants
 *   $env:EXPERIMENT_FIXTURES='2,3,4'      # optional
 *   $env:EXPERIMENT_RUNS='1'             # optional; defaults to 5
 *   $env:EXPERIMENT_MAX_CALLS='40'        # optional
 *   $env:EXPERIMENT_MAX_TOTAL_TOKENS='300000' # optional
 *   npx vitest run tests/timestamp-experiment.live.test.ts --reporter=verbose
 *
 * The harness loads GEMINI_API_KEY from the process, falling back to
 * .env.local without ever printing it. Raw failed responses and the first
 * passing V1/V5 cues are written only below scratch/out/, which is git-ignored.
 */

import { Buffer } from "node:buffer";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  FinishReason,
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type GenerateContentResponseUsageMetadata,
  type Schema,
} from "@google/genai";
import { describe, test } from "vitest";

import {
  TranscriptionValidationError,
  validateCaptionResult,
  validatePcmWav,
  type ValidatedCaptionResult,
} from "../lib/transcription/captionResult";
import { TRANSCRIPTION_PROMPT } from "../lib/transcription/executor";
import { EXECUTOR_TIMING } from "../lib/transcription/executorTiming";
import { selectGeminiModel } from "../lib/transcription/geminiModel";

const DEFAULT_FIXTURE_NUMBERS = [2, 3, 4] as const;
const DEFAULT_RUNS_PER_VARIANT = 5;
const DEFAULT_MAX_CALLS = 40;
const DEFAULT_MAX_TOTAL_TOKENS = 300_000;
const FULL_FILE_MAX_OUTPUT_TOKENS = 8_192;
const CHUNK_MAX_OUTPUT_TOKENS = 4_096;
const PREFLIGHT_FIXTURE = "fixture_4min_3.wav";
const CHUNK_SECONDS = 60;
const CHUNK_COUNT = 4;
const SAMPLE_RATE = 16_000;
const BYTES_PER_SAMPLE = 2;

const EXACT_DURATION_PROMPT =
  `${TRANSCRIPTION_PROMPT} The audio is exactly 240 seconds long. No timestamp may exceed 240 seconds.`;
const MMSS_PROMPT = EXACT_DURATION_PROMPT.replace(
  'Return ONLY a JSON array [{"start":0.0,"end":2.5,"text":"..."}] in seconds,',
  'Return ONLY a JSON array [{"start":"00:00.0","end":"00:02.5","text":"..."}] with start and end as "MM:SS" strings,',
);
const CHUNK_DURATION_PROMPT =
  `${TRANSCRIPTION_PROMPT} The audio is exactly 60 seconds long. No timestamp may exceed 60 seconds.`;

function captionSchema(timestampType: Type): Schema {
  return {
    type: Type.ARRAY,
    items: {
      type: Type.OBJECT,
      properties: {
        start: { type: timestampType },
        end: { type: timestampType },
        text: { type: Type.STRING },
      },
      required: ["start", "end", "text"],
      propertyOrdering: ["start", "end", "text"],
    },
  };
}

type VariantId = "V0" | "V1" | "V2" | "V3" | "V4" | "V5";

type Variant = Readonly<{
  id: VariantId;
  prompt: string;
  thinkingLevel: ThinkingLevel;
  responseSchema?: Schema;
  convertMmSs?: boolean;
  chunked?: boolean;
}>;

const VARIANTS: readonly Variant[] = [
  {
    id: "V0",
    prompt: TRANSCRIPTION_PROMPT,
    thinkingLevel: ThinkingLevel.LOW,
  },
  {
    id: "V1",
    prompt: EXACT_DURATION_PROMPT,
    thinkingLevel: ThinkingLevel.LOW,
  },
  {
    id: "V2",
    prompt: EXACT_DURATION_PROMPT,
    thinkingLevel: ThinkingLevel.LOW,
    responseSchema: captionSchema(Type.NUMBER),
  },
  {
    id: "V3",
    prompt: MMSS_PROMPT,
    thinkingLevel: ThinkingLevel.LOW,
    responseSchema: captionSchema(Type.STRING),
    convertMmSs: true,
  },
  {
    id: "V4",
    prompt: MMSS_PROMPT,
    thinkingLevel: ThinkingLevel.MEDIUM,
    responseSchema: captionSchema(Type.STRING),
    convertMmSs: true,
  },
  {
    id: "V5",
    prompt: CHUNK_DURATION_PROMPT,
    thinkingLevel: ThinkingLevel.LOW,
    chunked: true,
  },
];

type ProviderErrorDiagnostic = Readonly<{
  httpStatus: number | null;
  status: string | null;
  message: string;
}>;

type FailureDiagnostic = Readonly<{
  run: number;
  chunkIndex: number | null;
  reason: string;
  cueIndex: number | null;
  cueCount: number | null;
  offendingEnd: number | null;
  maxEnd: number | null;
  endPastDurationCount: number | null;
  providerError: ProviderErrorDiagnostic | null;
}>;

type RunResult = Readonly<{
  passed: boolean;
  wallClockMs: number;
  failures: readonly FailureDiagnostic[];
  result?: ValidatedCaptionResult;
}>;

type GroupResult = Readonly<{
  variant: VariantId;
  fixture: string;
  passes: number;
  geminiTimes: readonly number[];
  failures: readonly FailureDiagnostic[];
  runs: readonly Readonly<{
    run: number;
    wallClockMs: number;
    failures: readonly FailureDiagnostic[];
  }>[];
}>;

type PreparedFixture = Readonly<{
  name: string;
  durationSeconds: number;
  audioBase64: string;
  chunks: readonly string[];
}>;

type TokenTotals = {
  promptTokenCount: number;
  candidatesTokenCount: number;
  thoughtsTokenCount: number;
  totalTokenCount: number;
};

type ProviderCallResult = Readonly<
  | { ok: true; raw: string; outputTruncated: boolean }
  | { ok: false; error: ProviderErrorDiagnostic }
>;

function loadLocalEnvironment(): void {
  if (process.env.GEMINI_API_KEY) return;
  try {
    process.loadEnvFile(path.resolve(".env.local"));
  } catch {
    // The explicit missing-key error below is intentionally content-free.
  }
}

function selectedVariants(): readonly Variant[] {
  const configured = process.env.EXPERIMENT_VARIANTS?.trim();
  if (!configured) return VARIANTS;

  const requested = new Set(
    configured.split(",").map((value) => value.trim().toUpperCase()).filter(Boolean),
  );
  const unknown = [...requested].filter(
    (id) => !VARIANTS.some((variant) => variant.id === id),
  );
  if (unknown.length > 0 || requested.size === 0) {
    throw new Error(
      `EXPERIMENT_VARIANTS must contain only ${VARIANTS.map(({ id }) => id).join(", ")}.`,
    );
  }
  return VARIANTS.filter(({ id }) => requested.has(id));
}

function positiveIntegerSetting(name: string, fallback: number): number {
  const configured = process.env[name]?.trim();
  if (!configured) return fallback;
  if (!/^\d+$/.test(configured)) {
    throw new Error(`${name} must be a positive integer.`);
  }
  const value = Number(configured);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return value;
}

function selectedFixtures(): readonly string[] {
  const configured = process.env.EXPERIMENT_FIXTURES?.trim();
  const values = configured
    ? configured.split(",").map((value) => value.trim()).filter(Boolean)
    : DEFAULT_FIXTURE_NUMBERS.map(String);
  if (values.length === 0 || values.some((value) => !/^\d+$/.test(value))) {
    throw new Error("EXPERIMENT_FIXTURES must be a comma list of fixture numbers.");
  }
  const unique = [...new Set(values.map(Number))];
  if (unique.some((value) => !Number.isSafeInteger(value) || value <= 0)) {
    throw new Error("EXPERIMENT_FIXTURES must contain positive fixture numbers.");
  }
  return unique.map((number) => `fixture_4min_${number}.wav`);
}

function emptyTokenTotals(): TokenTotals {
  return {
    promptTokenCount: 0,
    candidatesTokenCount: 0,
    thoughtsTokenCount: 0,
    totalTokenCount: 0,
  };
}

function addUsage(
  target: TokenTotals,
  usage: GenerateContentResponseUsageMetadata | undefined,
): void {
  target.promptTokenCount += usage?.promptTokenCount ?? 0;
  target.candidatesTokenCount += usage?.candidatesTokenCount ?? 0;
  target.thoughtsTokenCount += usage?.thoughtsTokenCount ?? 0;
  target.totalTokenCount += usage?.totalTokenCount ?? 0;
}

function createTokenLedger(): {
  grand: TokenTotals;
  record: (
    variant: VariantId,
    usage: GenerateContentResponseUsageMetadata | undefined,
  ) => void;
  rows: (variants: readonly Variant[]) => readonly Record<string, string | number>[];
} {
  const grand = emptyTokenTotals();
  const byVariant = new Map<VariantId, TokenTotals>();
  return {
    grand,
    record(variant, usage) {
      const totals = byVariant.get(variant) ?? emptyTokenTotals();
      addUsage(totals, usage);
      addUsage(grand, usage);
      byVariant.set(variant, totals);
    },
    rows(variants) {
      return [
        ...variants.map(({ id }) => ({
          variant: id,
          ...(byVariant.get(id) ?? emptyTokenTotals()),
        })),
        { variant: "GRAND TOTAL", ...grand },
      ];
    },
  };
}

function plannedCallCount(
  variants: readonly Variant[],
  fixtureCount: number,
  runsPerVariant: number,
): number {
  const preflightCalls = variants.length;
  const fullRunCalls = variants.reduce(
    (total, variant) => total +
      fixtureCount * runsPerVariant * (variant.chunked ? CHUNK_COUNT : 1),
    0,
  );
  return preflightCalls + fullRunCalls;
}

function sanitizeProviderText(value: string, apiKey: string): string {
  return value
    .split(apiKey).join("[REDACTED]")
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[REDACTED]");
}

function sanitizeProviderMessage(value: string, apiKey: string): string {
  const sanitized = sanitizeProviderText(value, apiKey);
  if (
    /inlineData|audio\/wav|"contents"|"parts"/i.test(sanitized) ||
    sanitized.includes(TRANSCRIPTION_PROMPT)
  ) {
    return "[REDACTED_REQUEST_BODY]";
  }
  return sanitized
    .replace(/[A-Za-z0-9+/]{80,}={0,2}/g, "[REDACTED_DATA]")
    .slice(0, 200);
}

function asHttpStatus(value: unknown): number | null {
  const numeric = typeof value === "string" && /^\d{3}$/.test(value)
    ? Number(value)
    : value;
  return typeof numeric === "number" &&
      Number.isInteger(numeric) && numeric >= 100 && numeric <= 599
    ? numeric
    : null;
}

function providerErrorFor(error: unknown, apiKey: string): ProviderErrorDiagnostic {
  const record = error && typeof error === "object"
    ? error as Record<string, unknown>
    : null;
  const rawMessage = error instanceof Error
    ? error.message
    : typeof record?.message === "string"
      ? record.message
      : typeof error === "string"
        ? error
        : "Provider request failed";
  let responseStatus: unknown;
  let responseCode: unknown;
  try {
    const parsed = JSON.parse(rawMessage) as {
      error?: { code?: unknown; status?: unknown };
    };
    responseStatus = parsed.error?.status;
    responseCode = parsed.error?.code;
  } catch {
    // Non-JSON provider messages have no nested status string.
  }
  const httpStatus = asHttpStatus(record?.status ?? record?.code ?? responseCode);
  const streamedStatus = /^got status:\s*([A-Z][A-Z0-9_]+)\./.exec(rawMessage)?.[1];
  const rawStatus = typeof record?.status === "string"
    ? record.status
    : typeof record?.statusText === "string"
      ? record.statusText
      : typeof responseStatus === "string"
        ? responseStatus
        : streamedStatus ?? null;

  return {
    httpStatus,
    status: rawStatus === null ? null : sanitizeProviderText(rawStatus, apiKey),
    message: sanitizeProviderMessage(rawMessage, apiKey),
  };
}

function formatProviderError(error: ProviderErrorDiagnostic): string {
  return [
    `httpStatus=${error.httpStatus ?? "-"}`,
    `status=${error.status ?? "-"}`,
    `message=${error.message}`,
  ].join(",");
}

function parseMmSs(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const match = /^(\d{1,3}):([0-5]\d(?:\.\d+)?)$/.exec(value.trim());
  if (!match) return value;
  return Number(match[1]) * 60 + Number(match[2]);
}

function convertMmSsCues(raw: string): string {
  const trimmed = raw.trim();
  const unfenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed)?.[1] ?? trimmed;
  let parsed: unknown;
  try {
    parsed = JSON.parse(unfenced);
  } catch {
    return raw;
  }
  if (!Array.isArray(parsed)) return raw;
  return JSON.stringify(parsed.map((cue) => {
    if (!cue || typeof cue !== "object" || Array.isArray(cue)) return cue;
    const record = cue as Record<string, unknown>;
    return {
      ...record,
      start: parseMmSs(record.start),
      end: parseMmSs(record.end),
    };
  }));
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[middle - 1] + sorted[middle]) / 2)
    : sorted[middle];
}

function nullableNumber(value: number | undefined): number | null {
  return value ?? null;
}

function diagnosticFor(
  run: number,
  error: unknown,
  chunkIndex: number | null = null,
): FailureDiagnostic {
  if (!(error instanceof TranscriptionValidationError)) {
    return {
      run,
      chunkIndex,
      reason: "VALIDATION_EXCEPTION",
      cueIndex: null,
      cueCount: null,
      offendingEnd: null,
      maxEnd: null,
      endPastDurationCount: null,
      providerError: null,
    };
  }
  return {
    run,
    chunkIndex,
    reason: error.reason ?? error.code,
    cueIndex: nullableNumber(error.cueIndex),
    cueCount: nullableNumber(error.cueCount),
    offendingEnd: nullableNumber(error.offendingEnd),
    maxEnd: nullableNumber(error.maxEnd),
    endPastDurationCount: nullableNumber(error.endPastDurationCount),
    providerError: null,
  };
}

function providerFailure(
  run: number,
  error: ProviderErrorDiagnostic,
  chunkIndex: number | null = null,
): FailureDiagnostic {
  return {
    run,
    chunkIndex,
    reason: "PROVIDER_ERROR",
    cueIndex: null,
    cueCount: null,
    offendingEnd: null,
    maxEnd: null,
    endPastDurationCount: null,
    providerError: error,
  };
}

function outputTruncatedFailure(
  run: number,
  chunkIndex: number | null = null,
): FailureDiagnostic {
  return {
    run,
    chunkIndex,
    reason: "OUTPUT_TRUNCATED",
    cueIndex: null,
    cueCount: null,
    offendingEnd: null,
    maxEnd: null,
    endPastDurationCount: null,
    providerError: null,
  };
}

function formatFailures(failures: readonly FailureDiagnostic[]): string {
  if (failures.length === 0) return "-";
  return failures.map((failure) => {
    const location = [
      `run=${failure.run}`,
      ...(failure.chunkIndex === null ? [] : [`chunk=${failure.chunkIndex + 1}`]),
    ];
    if (failure.providerError) {
      return [...location, formatProviderError(failure.providerError)].join(",");
    }
    return [
      ...location,
      `reason=${failure.reason}`,
      `cueIndex=${failure.cueIndex ?? "-"}`,
      `cueCount=${failure.cueCount ?? "-"}`,
      `offendingEnd=${failure.offendingEnd ?? "-"}`,
      `maxEnd=${failure.maxEnd ?? "-"}`,
      `endPastDurationCount=${failure.endPastDurationCount ?? "-"}`,
    ].join(",");
  }).join("; ");
}

function findPcmData(bytes: Uint8Array): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  while (offset + 8 <= bytes.byteLength) {
    const chunkId = String.fromCharCode(...bytes.subarray(offset, offset + 4));
    const chunkLength = view.getUint32(offset + 4, true);
    const dataOffset = offset + 8;
    if (dataOffset + chunkLength > bytes.byteLength) break;
    if (chunkId === "data") return bytes.slice(dataOffset, dataOffset + chunkLength);
    offset = dataOffset + chunkLength + (chunkLength % 2);
  }
  throw new Error("Fixture has no readable PCM data chunk.");
}

function buildPcmWav(pcm: Uint8Array): Uint8Array {
  const wav = new Uint8Array(44 + pcm.byteLength);
  const view = new DataView(wav.buffer);
  const ascii = (offset: number, value: string): void => {
    for (let index = 0; index < value.length; index += 1) {
      wav[offset + index] = value.charCodeAt(index);
    }
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + pcm.byteLength, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * BYTES_PER_SAMPLE, true);
  view.setUint16(32, BYTES_PER_SAMPLE, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, pcm.byteLength, true);
  wav.set(pcm, 44);
  return wav;
}

function splitIntoMinuteWavs(bytes: Uint8Array): readonly Uint8Array[] {
  const pcm = findPcmData(bytes);
  const chunkBytes = CHUNK_SECONDS * SAMPLE_RATE * BYTES_PER_SAMPLE;
  if (pcm.byteLength !== chunkBytes * CHUNK_COUNT) {
    throw new Error("V5 requires an exact 240-second PCM fixture.");
  }
  return Array.from({ length: CHUNK_COUNT }, (_, index) => {
    const start = index * chunkBytes;
    return buildPcmWav(pcm.slice(start, start + chunkBytes));
  });
}

async function prepareFixture(name: string): Promise<PreparedFixture> {
  const file = await readFile(path.resolve("tests/fixtures", name));
  const wavBuffer = Uint8Array.from(file).buffer;
  const wav = validatePcmWav(wavBuffer, file.byteLength);
  return {
    name,
    durationSeconds: wav.durationSeconds,
    audioBase64: Buffer.from(wav.bytes).toString("base64"),
    chunks: splitIntoMinuteWavs(wav.bytes).map((chunk) => Buffer.from(chunk).toString("base64")),
  };
}

async function callProvider(
  ai: GoogleGenAI,
  model: string,
  variant: Variant,
  audioBase64: string,
  apiKey: string,
  recordUsage: (
    variant: VariantId,
    usage: GenerateContentResponseUsageMetadata | undefined,
  ) => void,
): Promise<ProviderCallResult> {
  try {
    const abortSignal = AbortSignal.timeout(EXECUTOR_TIMING.geminiDeadlineMs);
    const response = await ai.models.generateContent({
      model,
      contents: [{
        role: "user",
        parts: [
          { text: variant.prompt },
          { inlineData: { mimeType: "audio/wav", data: audioBase64 } },
        ],
      }],
      config: {
        thinkingConfig: { thinkingLevel: variant.thinkingLevel },
        httpOptions: { timeout: EXECUTOR_TIMING.geminiDeadlineMs },
        abortSignal,
        maxOutputTokens: variant.chunked
          ? CHUNK_MAX_OUTPUT_TOKENS
          : FULL_FILE_MAX_OUTPUT_TOKENS,
        ...(variant.responseSchema
          ? {
              responseMimeType: "application/json",
              responseSchema: variant.responseSchema,
            }
          : {}),
      },
    });
    recordUsage(variant.id, response.usageMetadata);
    return {
      ok: true,
      raw: response.text ?? "",
      outputTruncated: response.candidates?.some(
        ({ finishReason }) => finishReason === FinishReason.MAX_TOKENS,
      ) ?? false,
    };
  } catch (error) {
    return { ok: false, error: providerErrorFor(error, apiKey) };
  }
}

async function writeRawFailure(
  outputDirectory: string | null,
  filename: string,
  raw: string,
): Promise<void> {
  if (!outputDirectory) return;
  await writeFile(path.join(outputDirectory, filename), raw, "utf8");
}

async function runWholeFixture(
  ai: GoogleGenAI,
  model: string,
  variant: Variant,
  fixture: PreparedFixture,
  run: number,
  apiKey: string,
  outputDirectory: string | null,
  recordUsage: (
    variant: VariantId,
    usage: GenerateContentResponseUsageMetadata | undefined,
  ) => void,
): Promise<RunResult> {
  const started = performance.now();
  const provider = await callProvider(
    ai,
    model,
    variant,
    fixture.audioBase64,
    apiKey,
    recordUsage,
  );
  const wallClockMs = Math.round(performance.now() - started);
  if (!provider.ok) {
    return {
      passed: false,
      wallClockMs,
      failures: [providerFailure(run, provider.error)],
    };
  }
  if (provider.outputTruncated) {
    await writeRawFailure(
      outputDirectory,
      `${variant.id}-${fixture.name}-run-${run}.txt`,
      provider.raw,
    );
    return {
      passed: false,
      wallClockMs,
      failures: [outputTruncatedFailure(run)],
    };
  }

  const validationInput = variant.convertMmSs
    ? convertMmSsCues(provider.raw)
    : provider.raw;
  try {
    return {
      passed: true,
      wallClockMs,
      failures: [],
      result: validateCaptionResult(validationInput, fixture.durationSeconds),
    };
  } catch (error) {
    await writeRawFailure(
      outputDirectory,
      `${variant.id}-${fixture.name}-run-${run}.txt`,
      provider.raw,
    );
    return {
      passed: false,
      wallClockMs,
      failures: [diagnosticFor(run, error)],
    };
  }
}

async function runChunkedFixture(
  ai: GoogleGenAI,
  model: string,
  variant: Variant,
  fixture: PreparedFixture,
  run: number,
  apiKey: string,
  outputDirectory: string | null,
  recordUsage: (
    variant: VariantId,
    usage: GenerateContentResponseUsageMetadata | undefined,
  ) => void,
): Promise<RunResult> {
  const started = performance.now();
  const providerResults = await Promise.all(
    fixture.chunks.map((audioBase64) => callProvider(
      ai,
      model,
      variant,
      audioBase64,
      apiKey,
      recordUsage,
    )),
  );
  const wallClockMs = Math.round(performance.now() - started);
  const failures: FailureDiagnostic[] = [];
  const chunkResults: Array<ValidatedCaptionResult | null> = [];

  for (const [chunkIndex, provider] of providerResults.entries()) {
    if (!provider.ok) {
      failures.push(providerFailure(run, provider.error, chunkIndex));
      chunkResults.push(null);
      continue;
    }
    if (provider.outputTruncated) {
      failures.push(outputTruncatedFailure(run, chunkIndex));
      chunkResults.push(null);
      await writeRawFailure(
        outputDirectory,
        `${variant.id}-${fixture.name}-run-${run}-chunk-${chunkIndex + 1}.txt`,
        provider.raw,
      );
      continue;
    }
    try {
      chunkResults.push(validateCaptionResult(provider.raw, CHUNK_SECONDS));
    } catch (error) {
      failures.push(diagnosticFor(run, error, chunkIndex));
      chunkResults.push(null);
      await writeRawFailure(
        outputDirectory,
        `${variant.id}-${fixture.name}-run-${run}-chunk-${chunkIndex + 1}.txt`,
        provider.raw,
      );
    }
  }

  if (failures.length > 0) return { passed: false, wallClockMs, failures };

  const mergedCues = chunkResults.flatMap((chunk, chunkIndex) =>
    (chunk?.captions ?? []).map((cue) => ({
      start: cue.s + chunkIndex * CHUNK_SECONDS,
      end: cue.e + chunkIndex * CHUNK_SECONDS,
      text: cue.t,
    })),
  );
  const mergedRaw = JSON.stringify(mergedCues);
  try {
    return {
      passed: true,
      wallClockMs,
      failures: [],
      result: validateCaptionResult(mergedRaw, fixture.durationSeconds),
    };
  } catch (error) {
    await writeRawFailure(
      outputDirectory,
      `${variant.id}-${fixture.name}-run-${run}-merged.txt`,
      mergedRaw,
    );
    return {
      passed: false,
      wallClockMs,
      failures: [diagnosticFor(run, error)],
    };
  }
}

async function runVariant(
  ai: GoogleGenAI,
  model: string,
  variant: Variant,
  fixture: PreparedFixture,
  run: number,
  apiKey: string,
  outputDirectory: string | null,
  recordUsage: (
    variant: VariantId,
    usage: GenerateContentResponseUsageMetadata | undefined,
  ) => void,
): Promise<RunResult> {
  return variant.chunked
    ? runChunkedFixture(
        ai,
        model,
        variant,
        fixture,
        run,
        apiKey,
        outputDirectory,
        recordUsage,
      )
    : runWholeFixture(
        ai,
        model,
        variant,
        fixture,
        run,
        apiKey,
        outputDirectory,
        recordUsage,
      );
}

async function runPreflight(
  ai: GoogleGenAI,
  model: string,
  variant: Variant,
  fixture: PreparedFixture,
  apiKey: string,
  recordUsage: (
    variant: VariantId,
    usage: GenerateContentResponseUsageMetadata | undefined,
  ) => void,
): Promise<RunResult> {
  if (!variant.chunked) {
    return runWholeFixture(
      ai,
      model,
      variant,
      fixture,
      0,
      apiKey,
      null,
      recordUsage,
    );
  }

  const started = performance.now();
  const provider = await callProvider(
    ai,
    model,
    variant,
    fixture.chunks[0],
    apiKey,
    recordUsage,
  );
  const wallClockMs = Math.round(performance.now() - started);
  if (!provider.ok) {
    return {
      passed: false,
      wallClockMs,
      failures: [providerFailure(0, provider.error, 0)],
    };
  }
  if (provider.outputTruncated) {
    return {
      passed: false,
      wallClockMs,
      failures: [outputTruncatedFailure(0, 0)],
    };
  }
  try {
    return {
      passed: true,
      wallClockMs,
      failures: [],
      result: validateCaptionResult(provider.raw, CHUNK_SECONDS),
    };
  } catch (error) {
    return {
      passed: false,
      wallClockMs,
      failures: [diagnosticFor(0, error, 0)],
    };
  }
}

async function writeAlignmentCues(
  outputDirectory: string,
  variant: Variant,
  fixture: PreparedFixture,
  result: ValidatedCaptionResult,
): Promise<void> {
  const cues = result.captions.map((cue, index) => ({
    index: index + 1,
    start: cue.s,
    end: cue.e,
    text: cue.t,
  }));
  await writeFile(
    path.join(outputDirectory, `${variant.id}-${fixture.name}-first-pass-cues.json`),
    `${JSON.stringify(cues, null, 2)}\n`,
    "utf8",
  );
}

describe.skipIf(process.env.RUN_TIMESTAMP_EXPERIMENT !== "1")(
  "local Gemini timestamp experiment",
  () => {
    test("compares timestamp prompt and schema variants", async () => {
      loadLocalEnvironment();
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) throw new Error("GEMINI_API_KEY is missing.");

      const variants = selectedVariants();
      const fixtures = selectedFixtures();
      const runsPerVariant = positiveIntegerSetting(
        "EXPERIMENT_RUNS",
        DEFAULT_RUNS_PER_VARIANT,
      );
      const maxCalls = positiveIntegerSetting(
        "EXPERIMENT_MAX_CALLS",
        DEFAULT_MAX_CALLS,
      );
      const maxTotalTokens = positiveIntegerSetting(
        "EXPERIMENT_MAX_TOTAL_TOKENS",
        DEFAULT_MAX_TOTAL_TOKENS,
      );
      const callsPlanned = plannedCallCount(
        variants,
        fixtures.length,
        runsPerVariant,
      );
      const model = selectGeminiModel(process.env.GEMINI_MODEL);
      const ai = new GoogleGenAI({ apiKey });
      const tokenLedger = createTokenLedger();
      const recordUsage = tokenLedger.record;
      const session = new Date().toISOString().replace(/[:.]/g, "-");
      const outputDirectory = path.resolve("scratch/out", session);
      await mkdir(outputDirectory, { recursive: true });
      const results: GroupResult[] = [];
      const skippedVariants = new Set<VariantId>();
      let tokenBudgetExceeded = false;
      let allPreflightsFailedWithProviderError = false;

      console.info(`Timestamp experiment model: ${model}`);
      console.info(`Selected variants: ${variants.map(({ id }) => id).join(", ")}`);
      console.info(`Selected fixtures: ${fixtures.join(", ")}`);
      console.info(`Runs per variant per fixture: ${runsPerVariant}`);
      console.info(`Planned Gemini calls: ${callsPlanned} (hard maximum: ${maxCalls})`);
      console.info(`Output folder: ${path.relative(process.cwd(), outputDirectory)}`);
      if (callsPlanned > maxCalls) {
        throw new Error(
          `Planned Gemini calls (${callsPlanned}) exceed EXPERIMENT_MAX_CALLS (${maxCalls}); no calls were made.`,
        );
      }

      const preflightFixture = await prepareFixture(PREFLIGHT_FIXTURE);
      const preflight = [];
      for (const variant of variants) {
        const result = await runPreflight(
          ai,
          model,
          variant,
          preflightFixture,
          apiKey,
          recordUsage,
        );
        preflight.push({ variant, result });
        if (tokenLedger.grand.totalTokenCount > maxTotalTokens) {
          tokenBudgetExceeded = true;
          variants.forEach(({ id }) => skippedVariants.add(id));
          break;
        }
      }
      console.table(preflight.map(({ variant, result }) => ({
        variant: variant.id,
        result: result.passed ? "PASS" : "FAIL",
        failureReason: result.failures.map(({ reason }) => reason).join(", ") || "-",
        providerError: result.failures
          .filter(({ providerError }) => providerError !== null)
          .map(({ chunkIndex, providerError }) => [
            `chunk=${chunkIndex === null ? "-" : chunkIndex + 1}`,
            formatProviderError(providerError as ProviderErrorDiagnostic),
          ].join(","))
          .join("; ") || "-",
      })));
      allPreflightsFailedWithProviderError =
        preflight.length === variants.length &&
        preflight.every(({ result }) =>
          !result.passed &&
          result.failures.some(({ providerError }) => providerError !== null)
        );

      fullRun:
      for (const [variantIndex, variant] of variants.entries()) {
        if (tokenBudgetExceeded || allPreflightsFailedWithProviderError) break;
        for (const [fixtureIndex, fixtureName] of fixtures.entries()) {
          const fixture = await prepareFixture(fixtureName);
          const geminiTimes: number[] = [];
          const failures: FailureDiagnostic[] = [];
          const runs: GroupResult["runs"][number][] = [];
          let passes = 0;
          let alignmentWritten = false;

          let stopAfterGroup = false;
          for (let run = 1; run <= runsPerVariant; run += 1) {
            const result = await runVariant(
              ai,
              model,
              variant,
              fixture,
              run,
              apiKey,
              outputDirectory,
              recordUsage,
            );
            geminiTimes.push(result.wallClockMs);
            failures.push(...result.failures);
            runs.push({ run, wallClockMs: result.wallClockMs, failures: result.failures });
            if (result.passed) {
              passes += 1;
              if (
                !alignmentWritten &&
                (variant.id === "V1" || variant.id === "V5") &&
                result.result
              ) {
                await writeAlignmentCues(outputDirectory, variant, fixture, result.result);
                alignmentWritten = true;
              }
            }
            if (tokenLedger.grand.totalTokenCount > maxTotalTokens) {
              tokenBudgetExceeded = true;
              if (run < runsPerVariant || fixtureIndex < fixtures.length - 1) {
                skippedVariants.add(variant.id);
              }
              variants.slice(variantIndex + 1).forEach(({ id }) => {
                skippedVariants.add(id);
              });
              stopAfterGroup = true;
              break;
            }
          }

          results.push({
            variant: variant.id,
            fixture: fixture.name,
            passes,
            geminiTimes,
            failures,
            runs,
          });
          if (stopAfterGroup) break fullRun;
        }
      }

      console.table(results.map((result) => ({
        variant: result.variant,
        fixture: result.fixture,
        passes: `${result.passes}/${runsPerVariant}`,
        medianGeminiMs: median(result.geminiTimes),
        failureDiagnostics: formatFailures(result.failures),
      })));
      const chunkedResults = results.filter(({ variant }) => variant === "V5");
      if (chunkedResults.length > 0) {
        console.table(chunkedResults.flatMap((result) => result.runs.map((run) => ({
          variant: result.variant,
          fixture: result.fixture,
          run: run.run,
          wallClockMs: run.wallClockMs,
          perChunkFailureDiagnostics: formatFailures(run.failures),
        }))));
      }
      console.info(`Raw failing responses and alignment cues: ${path.relative(process.cwd(), outputDirectory)}`);
      if (tokenBudgetExceeded) {
        console.info(
          `Token budget exceeded: ${tokenLedger.grand.totalTokenCount} > ${maxTotalTokens}. ` +
          `Skipped variants: ${[...skippedVariants].join(", ") || "none (budget crossed after the final planned call)"}.`,
        );
      }
      console.info("Token usage totals (preflight and full run):");
      console.table(tokenLedger.rows(variants));

      if (allPreflightsFailedWithProviderError) {
        throw new Error("Every selected variant failed provider preflight; full run aborted.");
      }
    }, 3_600_000);
  },
);
