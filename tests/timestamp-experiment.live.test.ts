/**
 * Local-only Gemini timestamp experiment.
 *
 * PowerShell:
 *   $env:RUN_TIMESTAMP_EXPERIMENT='1'
 *   npx vitest run tests/timestamp-experiment.live.test.ts --reporter=verbose
 *
 * The harness loads GEMINI_API_KEY from the process, falling back to
 * .env.local without ever printing it. Raw failed responses are written only
 * below scratch/out/, which is git-ignored.
 */

import { Buffer } from "node:buffer";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type Schema,
} from "@google/genai";
import { describe, test } from "vitest";

import {
  TranscriptionValidationError,
  validateCaptionResult,
  validatePcmWav,
} from "../lib/transcription/captionResult";
import { TRANSCRIPTION_PROMPT } from "../lib/transcription/executor";
import { EXECUTOR_TIMING } from "../lib/transcription/executorTiming";
import { selectGeminiModel } from "../lib/transcription/geminiModel";

const RUNS_PER_VARIANT = 5;
const FIXTURES = [2, 3, 4].map((number) => `fixture_4min_${number}.wav`);

const EXACT_DURATION_PROMPT =
  `${TRANSCRIPTION_PROMPT} The audio is exactly 240 seconds long. No timestamp may exceed 240 seconds.`;
const MMSS_PROMPT = EXACT_DURATION_PROMPT.replace(
  'Return ONLY a JSON array [{"start":0.0,"end":2.5,"text":"..."}] in seconds,',
  'Return ONLY a JSON array [{"start":"00:00.0","end":"00:02.5","text":"..."}] with start and end as "MM:SS" strings,',
);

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

type Variant = Readonly<{
  id: "V0" | "V1" | "V2" | "V3" | "V4";
  prompt: string;
  thinkingLevel: ThinkingLevel;
  responseSchema?: Schema;
  convertMmSs?: boolean;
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
];

type FailureDiagnostic = Readonly<{
  run: number;
  reason: string;
  cueIndex: number | null;
  cueCount: number | null;
  offendingEnd: number | null;
  maxEnd: number | null;
  endPastDurationCount: number | null;
}>;

type GroupResult = Readonly<{
  variant: Variant["id"];
  fixture: string;
  passes: number;
  geminiTimes: readonly number[];
  failures: readonly FailureDiagnostic[];
}>;

function loadLocalEnvironment(): void {
  if (process.env.GEMINI_API_KEY) return;
  try {
    process.loadEnvFile(path.resolve(".env.local"));
  } catch {
    // The explicit missing-key error below is intentionally content-free.
  }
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
): FailureDiagnostic {
  if (!(error instanceof TranscriptionValidationError)) {
    return {
      run,
      reason: "VALIDATION_EXCEPTION",
      cueIndex: null,
      cueCount: null,
      offendingEnd: null,
      maxEnd: null,
      endPastDurationCount: null,
    };
  }
  return {
    run,
    reason: error.reason ?? error.code,
    cueIndex: nullableNumber(error.cueIndex),
    cueCount: nullableNumber(error.cueCount),
    offendingEnd: nullableNumber(error.offendingEnd),
    maxEnd: nullableNumber(error.maxEnd),
    endPastDurationCount: nullableNumber(error.endPastDurationCount),
  };
}

function formatFailures(failures: readonly FailureDiagnostic[]): string {
  if (failures.length === 0) return "-";
  return failures.map((failure) => [
    `run=${failure.run}`,
    `reason=${failure.reason}`,
    `cueIndex=${failure.cueIndex ?? "-"}`,
    `cueCount=${failure.cueCount ?? "-"}`,
    `offendingEnd=${failure.offendingEnd ?? "-"}`,
    `maxEnd=${failure.maxEnd ?? "-"}`,
    `endPastDurationCount=${failure.endPastDurationCount ?? "-"}`,
  ].join(",")).join("; ");
}

describe.skipIf(process.env.RUN_TIMESTAMP_EXPERIMENT !== "1")(
  "local Gemini timestamp experiment",
  () => {
    test("compares timestamp prompt and schema variants", async () => {
      loadLocalEnvironment();
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) throw new Error("GEMINI_API_KEY is missing.");

      const model = selectGeminiModel(process.env.GEMINI_MODEL);
      const ai = new GoogleGenAI({ apiKey });
      const session = new Date().toISOString().replace(/[:.]/g, "-");
      const outputDirectory = path.resolve("scratch/out", session);
      await mkdir(outputDirectory, { recursive: true });
      const results: GroupResult[] = [];

      console.info(`Timestamp experiment model: ${model}`);
      console.info(`Runs: ${VARIANTS.length * FIXTURES.length * RUNS_PER_VARIANT} sequential calls`);

      for (const variant of VARIANTS) {
        for (const fixture of FIXTURES) {
          const fixturePath = path.resolve("tests/fixtures", fixture);
          const file = await readFile(fixturePath);
          const wavBuffer = Uint8Array.from(file).buffer;
          const wav = validatePcmWav(wavBuffer, file.byteLength);
          const audioBase64 = Buffer.from(wav.bytes).toString("base64");
          const geminiTimes: number[] = [];
          const failures: FailureDiagnostic[] = [];
          let passes = 0;

          for (let run = 1; run <= RUNS_PER_VARIANT; run += 1) {
            const started = performance.now();
            let raw: string;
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
                  ...(variant.responseSchema
                    ? {
                        responseMimeType: "application/json",
                        responseSchema: variant.responseSchema,
                      }
                    : {}),
                },
              });
              raw = response.text ?? "";
              geminiTimes.push(Math.round(performance.now() - started));
            } catch {
              geminiTimes.push(Math.round(performance.now() - started));
              failures.push({
                run,
                reason: "PROVIDER_ERROR",
                cueIndex: null,
                cueCount: null,
                offendingEnd: null,
                maxEnd: null,
                endPastDurationCount: null,
              });
              continue;
            }

            const validationInput = variant.convertMmSs
              ? convertMmSsCues(raw)
              : raw;
            try {
              validateCaptionResult(validationInput, wav.durationSeconds);
              passes += 1;
            } catch (error) {
              failures.push(diagnosticFor(run, error));
              await writeFile(
                path.join(outputDirectory, `${variant.id}-${fixture}-run-${run}.txt`),
                raw,
                "utf8",
              );
            }
          }

          results.push({ variant: variant.id, fixture, passes, geminiTimes, failures });
        }
      }

      console.table(results.map((result) => ({
        variant: result.variant,
        fixture: result.fixture,
        passes: `${result.passes}/${RUNS_PER_VARIANT}`,
        medianGeminiMs: median(result.geminiTimes),
        failureDiagnostics: formatFailures(result.failures),
      })));
      console.info(`Raw failing responses: ${path.relative(process.cwd(), outputDirectory)}`);
    }, 3_600_000);
  },
);
