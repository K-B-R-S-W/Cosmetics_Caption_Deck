import { describe, expect, it } from "vitest";

import {
  captionEditorReducer,
  createCaptionEditorState,
  type CaptionEditorState,
} from "./commands";
import {
  MINIMUM_CUE_DURATION_MS,
  createProjectDocument,
  fromTranscriptionResult,
  recalculateApproximateWords,
  validateDocument,
  type CaptionCue,
  type DocumentValidationErrorCode,
  type ProjectDocument,
  type TranscriptionCaption,
} from "./document";
import { regroupCues, type RegroupMode } from "./regroup";

const MODES = ["auto", 2, 3, 4, 5] as const satisfies readonly RegroupMode[];
const CLICK_SEQUENCE = [2, 3, 4, 5, "auto", 5, 3, 2, "auto", 4, 2, 5, 3, 4] as const satisfies readonly RegroupMode[];
const VOCABULARY = [
  "\u0d85\u0daf",
  "\u0d85\u0db4\u0dd2",
  "\u0db6\u0dbd\u0db8\u0dd4",
  "\u0dc4\u0ddc\u0db3\u0db8",
  "skincare",
  "products",
  "Welcome",
  "to",
  "our",
  "new",
  "video",
  "about",
  "glow",
  "routine",
] as const;

type Variant = "original" | "edited" | "tight";
type FailureCounts = Record<string, number>;

function lcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

function integer(random: () => number, minimum: number, maximum: number): number {
  return minimum + Math.floor(random() * (maximum - minimum + 1));
}

function transcript(seed: number, tight: boolean): {
  captions: TranscriptionCaption[];
  durationMs: number;
} {
  const random = lcg(seed);
  const captions: TranscriptionCaption[] = [];
  let cursorMs = 0;
  for (let captionIndex = 0; captionIndex < 30; captionIndex += 1) {
    const count = integer(random, 1, 7);
    const words: Array<{ text: string; start: number; end: number }> = [];
    const tokens: string[] = [];
    let wordCursorMs = cursorMs;
    for (let wordIndex = 0; wordIndex < count; wordIndex += 1) {
      if (wordIndex > 0) wordCursorMs += tight ? 0 : integer(random, 0, 300);
      const text = VOCABULARY[integer(random, 0, VOCABULARY.length - 1)];
      const durationMs = tight ? integer(random, 70, 180) : integer(random, 70, 570);
      tokens.push(text);
      words.push({
        text,
        start: wordCursorMs / 1_000,
        end: (wordCursorMs + durationMs) / 1_000,
      });
      wordCursorMs += durationMs;
    }
    const punctuated = random() < 0.3;
    captions.push({
      s: cursorMs / 1_000,
      e: wordCursorMs / 1_000,
      t: `${tokens.join(" ")}${punctuated ? "." : ""}`,
      words,
      timingSource: "model",
    });
    const captionGapMs = tight
      ? 0
      : random() < 0.08
        ? 1_200
        : integer(random, 0, 500);
    cursorMs = wordCursorMs + captionGapMs;
  }
  return { captions, durationMs: cursorMs + 2_000 };
}

function sequentialIds(seed: number): () => string {
  let sequence = 0;
  return () => `property-${seed}-${sequence += 1}`;
}

function documentFor(seed: number, variant: Variant): {
  document: ProjectDocument;
  durationMs: number;
} {
  const generated = transcript(seed, variant === "tight");
  let cues = fromTranscriptionResult(generated.captions, sequentialIds(seed));
  if (variant === "edited") {
    cues = cues.map((cue, index) => index % 4 === 1
      ? recalculateApproximateWords(cue, {
        text: cue.text.replace(/^\S+/u, index % 8 === 1 ? "edited" : "\u0dc3\u0d82\u0dc3\u0dca\u0d9a\u0dbb\u0dab\u0dba"),
      }, sequentialIds(seed + 10_000))
      : cue);
  }
  return {
    document: createProjectDocument({ cues }),
    durationMs: generated.durationMs,
  };
}

function flattenedWords(document: ProjectDocument): Array<readonly [string, string]> {
  return document.cues.flatMap((cue) => cue.words.map((word) => [word.id, word.text] as const));
}

function sameCues(left: ProjectDocument, right: ProjectDocument): boolean {
  return JSON.stringify(left.cues) === JSON.stringify(right.cues);
}

function increment(counts: FailureCounts, mode: RegroupMode, code: string): void {
  const key = `${String(mode)}:${code}`;
  counts[key] = (counts[key] ?? 0) + 1;
}

function assertCueInvariants(document: ProjectDocument): string[] {
  const failures: string[] = [];
  const ordered = [...document.cues].sort((left, right) =>
    left.startMs - right.startMs || left.endMs - right.endMs);
  ordered.forEach((cue, index) => {
    if (!(cue.startMs < cue.endMs)) failures.push(`cue-order:${cue.id}`);
    if (cue.endMs - cue.startMs < MINIMUM_CUE_DURATION_MS) failures.push(`cue-duration:${cue.id}`);
    if (index > 0 && cue.startMs < ordered[index - 1].endMs) failures.push(`cue-overlap:${cue.id}`);
    for (const word of cue.words) {
      if (word.startMs < cue.startMs || word.endMs > cue.endMs || word.endMs <= word.startMs) {
        failures.push(`word-outside:${word.id}`);
      }
    }
  });
  return failures;
}

function recordValidation(
  result: ReturnType<typeof validateDocument>,
  mode: RegroupMode,
  firstCounts: FailureCounts,
  allCounts: FailureCounts,
): void {
  if (result.valid) return;
  increment(firstCounts, mode, result.errors[0].code);
  for (const code of new Set(result.errors.map((error) => error.code))) {
    increment(allCounts, mode, code);
  }
}

function inspectAttempt(
  state: CaptionEditorState,
  mode: RegroupMode,
  durationMs: number,
  firstCounts: FailureCounts,
  allCounts: FailureCounts,
  failures: string[],
  label: string,
): CaptionEditorState {
  const before = state.present;
  const beforeWords = flattenedWords(before);
  const direct = regroupCues(before, mode, { videoDurationMs: durationMs });
  if (!direct.ok) {
    increment(firstCounts, mode, direct.error);
    increment(allCounts, mode, direct.error);
  } else {
    const directValidation = validateDocument(direct.document, durationMs);
    if (!directValidation.valid) {
      for (const code of new Set(directValidation.errors.map((error) => error.code))) {
        const countKey = `${String(mode)}:${code}`;
        if (!(countKey in allCounts)) {
          const error = directValidation.errors.find((item) => item.code === code);
          const cue = direct.document.cues.find((item) => item.id === error?.cueId);
          const ordered = [...direct.document.cues].sort((left, right) =>
            left.startMs - right.startMs || left.endMs - right.endMs);
          const cueIndex = cue ? ordered.indexOf(cue) : -1;
          console.info("REGROUP_PROPERTY_FIRST_EXAMPLE", JSON.stringify({
            label,
            mode,
            code,
            cue: cue && { startMs: cue.startMs, endMs: cue.endMs },
            word: cue?.words.find((word) => word.id === error?.wordId),
            previousCue: cueIndex > 0
              ? { startMs: ordered[cueIndex - 1].startMs, endMs: ordered[cueIndex - 1].endMs,
                lastWord: ordered[cueIndex - 1].words.at(-1) }
              : null,
            firstWord: cue?.words[0],
          }));
        }
      }
    }
    recordValidation(directValidation, mode, firstCounts, allCounts);
    if (JSON.stringify(flattenedWords(direct.document)) !== JSON.stringify(beforeWords)) {
      failures.push(`${label}:${String(mode)}:word-sequence`);
    }
    failures.push(...assertCueInvariants(direct.document)
      .map((failure) => `${label}:${String(mode)}:${failure}`));
  }

  const next = captionEditorReducer(state, { type: "regroupCues", mode });
  const changed = next.present !== before;
  if (!changed) {
    if (next.notice?.code !== "REGROUP_UNCHANGED") {
      failures.push(`${label}:${String(mode)}:notice:${next.notice?.code ?? "none"}`);
    } else if (before.wordGrouping !== mode || (direct.ok && direct.changed)) {
      failures.push(`${label}:${String(mode)}:invalid-unchanged`);
    }
    return next;
  }
  const validation = validateDocument(next.present, durationMs);
  if (!validation.valid) failures.push(`${label}:${String(mode)}:committed:${validation.errors[0].code}`);
  if (JSON.stringify(flattenedWords(next.present)) !== JSON.stringify(beforeWords)) {
    failures.push(`${label}:${String(mode)}:committed-word-sequence`);
  }
  failures.push(...assertCueInvariants(next.present)
    .map((failure) => `${label}:${String(mode)}:${failure}`));
  const undone = captionEditorReducer(next, { type: "undo" });
  if (!sameCues(undone.present, before)) failures.push(`${label}:${String(mode)}:undo`);
  return next;
}

describe("regroupCues generated editor documents", () => {
  it("pins fractional endpoints without changing integer middle boundaries", () => {
    const integerCue = recalculateApproximateWords({
      id: "integer",
      startMs: 0,
      endMs: 1_000,
      text: "one two three",
      words: [],
    }, {}, sequentialIds(90_000));
    expect(integerCue.words.map(({ startMs, endMs }) => [startMs, endMs])).toEqual([
      [0, 333],
      [333, 667],
      [667, 1_000],
    ]);

    const fractionalCue = recalculateApproximateWords({
      id: "fractional",
      startMs: 0.5,
      endMs: 1_651.5882352941176,
      text: "one two three four",
      words: [],
    }, {}, sequentialIds(90_001));
    expect(fractionalCue.words[0].startMs).toBe(fractionalCue.startMs);
    expect(fractionalCue.words.at(-1)?.endMs).toBe(fractionalCue.endMs);
  });

  it("keeps every regroup valid across modes and repeated clicks", () => {
    const firstValidationErrors: FailureCounts = {};
    const allValidationErrors: FailureCounts = {};
    const failures: string[] = [];
    for (const variant of ["original", "edited", "tight"] as const) {
      for (let seed = 1; seed <= 80; seed += 1) {
        const fixture = documentFor(seed, variant);
        for (const mode of MODES) {
          const originalState = {
            ...createCaptionEditorState(structuredClone(fixture.document)),
            videoDurationMs: fixture.durationMs,
          };
          inspectAttempt(
            originalState,
            mode,
            fixture.durationMs,
            firstValidationErrors,
            allValidationErrors,
            failures,
            `${variant}:${seed}:original`,
          );
        }
        let sequenceState: CaptionEditorState = {
          ...createCaptionEditorState(structuredClone(fixture.document)),
          videoDurationMs: fixture.durationMs,
        };
        for (const [index, mode] of CLICK_SEQUENCE.entries()) {
          sequenceState = inspectAttempt(
            sequenceState,
            mode,
            fixture.durationMs,
            firstValidationErrors,
            allValidationErrors,
            failures,
            `${variant}:${seed}:sequence-${index + 1}`,
          );
        }
      }
    }
    console.info("REGROUP_PROPERTY_FIRST_ERRORS", JSON.stringify(firstValidationErrors));
    console.info("REGROUP_PROPERTY_ALL_ERRORS", JSON.stringify(allValidationErrors));
    expect(failures.slice(0, 20), `${failures.length} regroup invariant failures`).toEqual([]);
  });
});
