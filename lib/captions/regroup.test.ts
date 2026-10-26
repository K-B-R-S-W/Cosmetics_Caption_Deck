import { describe, expect, it } from "vitest";

import {
  createProjectDocument,
  recalculateApproximateWords,
  validateDocument,
  type CaptionCue,
  type TimedWord,
} from "./document";
import { REGROUPING_RULES, regroupCues, type RegroupMode } from "./regroup";

function cueFromWords(
  id: string,
  texts: readonly string[],
  startMs = 0,
  wordDurationMs = 300,
  gapMs = 0,
  timingSource: TimedWord["timingSource"] = "provider",
): CaptionCue {
  const words = texts.map((text, index): TimedWord => {
    const wordStart = startMs + index * (wordDurationMs + gapMs);
    return {
      id: `${id}-word-${index + 1}`,
      text,
      startMs: wordStart,
      endMs: wordStart + wordDurationMs,
      timingSource,
    };
  });
  return {
    id,
    startMs: words[0].startMs,
    endMs: words.at(-1)!.endMs,
    text: texts.join(" "),
    words,
  };
}

function successful(
  cues: readonly CaptionCue[],
  mode: RegroupMode,
  videoDurationMs?: number,
) {
  const result = regroupCues(createProjectDocument({ cues: [...cues] }), mode, {
    videoDurationMs,
  });
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.error);
  return result;
}

function joinedTokens(cues: readonly CaptionCue[]): string {
  return cues.flatMap((cue) => cue.words.map((word) => word.text)).join(" ");
}

const fixtures = {
  sinhala: [
    "මම", "අද", "වෙළඳසැලට", "ගියා.", "එහි", "හොඳ", "නිෂ්පාදන", "තිබුණා.",
    "අපි", "ඒවා", "හොඳින්", "බැලුවා.", "පසුව", "ගෙදර", "යන්න", "පිටත්", "වුණා.",
  ],
  mixed: [
    "අද", "launch", "එක", "හොඳයි!", "CaptionDeck", "වලින්", "captions", "හදමු.",
    "Next", "review", "එක", "කරමු?", "හරි", "දැන්", "export", "කරන්න.",
  ],
  joiners: [
    "ක්\u200dරමය", "ශ්\u200dරී", "සං\u200cයෝග", "රකිමු.", "emoji", "👩‍💻", "සමඟ", "පෙන්වමු.",
    "අකුරු", "වෙන්", "නොකර", "තබමු.",
  ],
} as const;

describe("regroupCues", () => {
  it.each(["auto", 2, 3, 4, 5] as const)(
    "preserves Sinhala, mixed-language, and joiner tokens in %s mode",
    (mode) => {
      for (const [fixtureName, words] of Object.entries(fixtures)) {
        const source = cueFromWords(fixtureName, words);
        const result = successful([source], mode, source.endMs + 1_000);
        expect(joinedTokens(result.document.cues)).toBe(words.join(" "));
        expect(result.document.cues.every((cue) => cue.endMs - cue.startMs >= 300))
          .toBe(true);
        expect(validateDocument(result.document, source.endMs + 1_000).valid).toBe(true);
      }
    },
  );

  it.each([2, 3, 4, 5] as const)("groups %i consecutive words", (mode) => {
    const words = Array.from({ length: mode * 2 }, (_, index) => `w${index + 1}`);
    const result = successful([cueFromWords("source", words)], mode);
    expect(result.document.cues.map((cue) => cue.words.length)).toEqual([mode, mode]);
  });

  it("uses auto sentence and provider-gap boundaries", () => {
    const source = cueFromWords("auto", ["One", "two.", "Three", "four", "five"]);
    source.words[3] = { ...source.words[3], startMs: 1_550, endMs: 1_850 };
    source.words[4] = { ...source.words[4], startMs: 1_850, endMs: 2_150 };
    source.endMs = 2_150;
    const result = successful([source], "auto", 3_000);
    expect(result.document.cues.map((cue) => cue.text)).toEqual([
      "One two.",
      "Three",
      "four five",
    ]);
  });

  it("never groups across a one-second silent gap in numbered modes", () => {
    const source = cueFromWords("gap", ["one", "two", "three", "four"]);
    source.words[2] = { ...source.words[2], startMs: 1_600, endMs: 1_900 };
    source.words[3] = { ...source.words[3], startMs: 1_900, endMs: 2_200 };
    source.endMs = 2_200;
    const result = successful([source], 4, 2_500);
    expect(result.document.cues.map((cue) => cue.text)).toEqual([
      "one two",
      "three four",
    ]);
  });

  it("extends a short generated group into adjacent free silence to 600 ms", () => {
    const source = cueFromWords("short", ["word"], 200, 200);
    const result = successful([source], 2, 1_000);
    expect(result.document.cues[0]).toMatchObject({ startMs: 0, endMs: 600 });
  });

  it("merges a group that cannot reach the 600 ms target without overlap", () => {
    const source = cueFromWords("merge", ["one", "two", "three", "four"], 0, 100, 0);
    const result = successful([source], 2, 1_000);
    expect(result.document.cues).toHaveLength(1);
    expect(result.document.cues[0].text).toBe("one two three four");
    expect(result.document.cues[0].endMs - result.document.cues[0].startMs).toBe(600);
  });

  it("returns a typed failure rather than producing a cue under 300 ms", () => {
    const result = regroupCues(createProjectDocument({
      cues: [cueFromWords("impossible", ["word"], 0, 100)],
    }), 2);
    expect(result).toEqual({ ok: false, error: "REGROUPING_IMPOSSIBLE" });
  });

  it("preserves provider and manual timings and recalculates approximate timings", () => {
    const source = cueFromWords("timing", ["one", "two", "three"], 100, 200);
    source.words[1] = { ...source.words[1], timingSource: "manual" };
    source.words[2] = { ...source.words[2], timingSource: "approximate" };
    const result = successful([source], 3, 1_500);
    const words = result.document.cues[0].words;
    expect(words[0]).toMatchObject({ startMs: 100, endMs: 300, timingSource: "provider" });
    expect(words[1]).toMatchObject({ startMs: 300, endMs: 500, timingSource: "manual" });
    expect(words[2].timingSource).toBe("approximate");
    expect(words[2].startMs).toBeGreaterThanOrEqual(result.document.cues[0].startMs);
    expect(words[2].endMs).toBeLessThanOrEqual(result.document.cues[0].endMs);
  });

  it.each(["auto", 2, 3, 4, 5] as const)(
    "preserves manual word times and speech gaps in %s mode",
    (mode) => {
      const source = cueFromWords(
        "manual-gap",
        ["one", "two", "three", "four", "five"],
        0,
        150,
        100,
        "manual",
      );
      const original = source.words.map((word) => ({ ...word }));
      const result = successful([source], mode, 2_000);
      expect(result.document.cues.flatMap((cue) => cue.words)).toEqual(original);
      expect(result.document.cues.flatMap((cue) => cue.words)
        .every((word) => word.timingSource === "manual")).toBe(true);
    },
  );

  it("is idempotent for the same mode and stable when switching modes", () => {
    const source = createProjectDocument({
      cues: [cueFromWords("source", ["one", "two", "three", "four", "five", "six"], 0, 300)],
    });
    const first = regroupCues(source, 3);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const second = regroupCues(first.document, 3);
    expect(second.ok && second.changed).toBe(false);
    if (!second.ok) return;
    expect(second.document.cues).toEqual(first.document.cues);

    const byTwo = regroupCues(second.document, 2);
    expect(byTwo.ok).toBe(true);
    if (!byTwo.ok) return;
    const automatic = regroupCues(byTwo.document, "auto");
    expect(automatic.ok).toBe(true);
    if (!automatic.ok) return;
    expect(joinedTokens(automatic.document.cues)).toBe("one two three four five six");
  });

  it("keeps selection on the cue containing the selected cue's first word", () => {
    const first = cueFromWords("first", ["one", "two"], 0, 300);
    const second = cueFromWords("second", ["three", "four"], 700, 300);
    const result = regroupCues(createProjectDocument({
      cues: [first, second],
      selectedCueId: second.id,
    }), 3, { videoDurationMs: 2_000 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const selected = result.document.cues.find(
      (cue) => cue.id === result.document.selectedCueId,
    );
    expect(selected?.words.some((word) => word.id === second.words[0].id)).toBe(true);
  });

  it("inherits and clones the first source cue highlight override", () => {
    const source = cueFromWords("source", ["one", "two", "three"], 0, 300);
    source.highlightOverride = {
      ...createProjectDocument().highlight,
      mode: "sweep",
      activeWordBox: { ...createProjectDocument().highlight.activeWordBox },
    };
    source.wordTimingOverride = { offsetMs: 120, speed: 0.9 };
    const result = regroupCues(createProjectDocument({ cues: [source] }), 2, {
      videoDurationMs: 2_000,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.document.cues[0].highlightOverride).toEqual(source.highlightOverride);
    expect(result.document.cues[0].highlightOverride).not.toBe(source.highlightOverride);
    expect(result.document.cues[0].wordTimingOverride).toEqual(source.wordTimingOverride);
    expect(result.document.cues[0].wordTimingOverride).not.toBe(source.wordTimingOverride);
  });

  it("documents all thresholds in one exported object", () => {
    expect(REGROUPING_RULES).toEqual({
      autoMaximumWords: 4,
      providerBreakGapMs: 350,
      hardSilentGapMs: 1_000,
      targetCueDurationMs: 600,
      minimumCueDurationMs: 300,
    });
  });

  it("regroups a 300-cue document without quadratic slowdown", () => {
    const cues = Array.from({ length: 300 }, (_, index) =>
      cueFromWords(`cue-${index}`, [`w${index * 2}`, `w${index * 2 + 1}`], index * 700, 300)
    );
    const startedAt = performance.now();
    const result = regroupCues(createProjectDocument({ cues }), 2, {
      videoDurationMs: 210_000,
    });
    const elapsedMs = performance.now() - startedAt;
    expect(result.ok).toBe(true);
    expect(elapsedMs).toBeLessThan(250);
  });
});
