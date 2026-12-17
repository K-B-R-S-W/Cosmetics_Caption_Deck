import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  captionEditorReducer,
  createCaptionEditorState,
  type CaptionEditorState,
} from "./commands";
import {
  createProjectDocument,
  fromTranscriptionResult,
  type CaptionCue,
  type TimedWord,
  type TranscriptionCaption,
  validateDocument,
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

function wordIdentity(cues: readonly CaptionCue[]) {
  return cues.flatMap((cue) =>
    cue.words.map((word) => ({
      id: word.id,
      text: word.text,
      startMs: word.startMs,
      endMs: word.endMs,
      timingSource: word.timingSource,
    }))
  );
}

function histogram(cues: readonly CaptionCue[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const cue of cues) {
    const key = String(cue.words.length);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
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
    "ක්‍රමය", "ශ්‍රී", "සං‍යෝග", "රකිමු.", "emoji", "👩‍💻", "සමඟ", "පෙන්වමු.",
    "අකුරු", "වෙන්", "නොකර", "තබමු.",
  ],
} as const;

describe("exact-N regrouping", () => {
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

  it.each([2, 3, 4, 5] as const)("uses exactly %i words per group", (mode) => {
    const words = Array.from({ length: 24 }, (_, index) => `w${index + 1}`);
    const result = successful([cueFromWords("source", words, 0, 300)], mode, 20_000);
    const expected: number[] = Array.from({ length: Math.floor(24 / mode) }, () => mode);
    if (24 % mode !== 0) expected.push(24 % mode);
    expect(result.document.cues.map((cue) => cue.words.length)).toEqual(expected);
  });

  it("does not break fixed modes at sentence ends", () => {
    const words = ["One.", "two", "three", "four"];
    const result = successful([cueFromWords("sentence", words, 0, 300)], 4, 5_000);
    expect(result.document.cues.map((cue) => cue.text)).toEqual(["One. two three four"]);
  });

  it.each([2, 3] as const)("groups 24 words at 180 ms in mode %i", (mode) => {
    const words = Array.from({ length: 24 }, (_, index) => `w${index + 1}`);
    const source = cueFromWords("bug", words, 0, 180);
    const result = successful([source], mode, source.endMs);
    expect(result.document.cues).toHaveLength(24 / mode);
    expect(result.document.cues.every((cue) => cue.words.length === mode)).toBe(true);
    expect(result.document.cues.every((cue) => cue.endMs - cue.startMs >= 300)).toBe(true);
    expect(result.notices).toEqual([]);
  });

  it.each([2, 3, 4, 5] as const)("handles 24 words at 250 ms in mode %i", (mode) => {
    const words = Array.from({ length: 24 }, (_, index) => `w${index + 1}`);
    const result = successful([cueFromWords("short", words, 0, 250)], mode, 10_000);
    const expected: number[] = Array.from({ length: Math.floor(24 / mode) }, () => mode);
    if (24 % mode !== 0) expected.push(24 % mode);
    expect(result.document.cues.map((cue) => cue.words.length)).toEqual(expected);
    expect(result.document.cues.every((cue) => cue.endMs - cue.startMs >= 300)).toBe(true);
  });

  it.each([2, 3, 4, 5] as const)("handles 24 words at 300 ms in mode %i", (mode) => {
    const words = Array.from({ length: 24 }, (_, index) => `w${index + 1}`);
    const result = successful([cueFromWords("exact", words, 0, 300)], mode, 10_000);
    const expected: number[] = Array.from({ length: Math.floor(24 / mode) }, () => mode);
    if (24 % mode !== 0) expected.push(24 % mode);
    expect(result.document.cues.map((cue) => cue.words.length)).toEqual(expected);
  });

  it("keeps a 400 ms pause inside the group and cuts at 1000 ms", () => {
    const source = cueFromWords("pause", ["one", "two", "three", "four"], 0, 300);
    source.words[2] = { ...source.words[2], startMs: 700, endMs: 1_000 };
    source.words[3] = { ...source.words[3], startMs: 1_000, endMs: 1_300 };
    source.endMs = 1_300;
    const small = successful([source], 4, 2_000);
    expect(small.document.cues.map((cue) => cue.text)).toEqual(["one two three four"]);
    expect(small.document.cues).toHaveLength(1);
  });

  it("cuts at a hard 1000 ms silent gap in every fixed mode", () => {
    for (const mode of [2, 3, 4, 5] as const) {
      const source = cueFromWords("gap", ["one", "two", "three", "four"], 0, 300);
      source.words[2] = { ...source.words[2], startMs: 1_600, endMs: 1_900 };
      source.words[3] = { ...source.words[3], startMs: 1_900, endMs: 2_200 };
      source.endMs = 2_200;
      const result = successful([source], mode, 2_500);
      expect(result.document.cues.map((cue) => cue.text)).toEqual([
        "one two",
        "three four",
      ]);
    }
  });

  it("keeps the final remainder in fixed modes", () => {
    for (const [mode, expected] of [
      [2, [2, 2, 1]],
      [3, [3, 2]],
      [4, [4, 1]],
      [5, [5]],
    ] as const) {
      const words = Array.from({ length: 5 }, (_, index) => `w${index + 1}`);
      const result = successful([cueFromWords("remainder", words, 0, 300)], mode, 5_000);
      expect(result.document.cues.map((cue) => cue.words.length)).toEqual(expected);
    }
  });

  it("keeps auto to four words and honours sentence and provider gaps", () => {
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
    expect(result.document.cues.every((cue) => cue.words.length <= 4)).toBe(true);
  });
});

describe("short groups, notices and overlaps", () => {
  it("pads only the cue end into following silence to 300 ms", () => {
    const source = cueFromWords("short", ["word"], 200, 200);
    const result = successful([source], 2, 1_000);
    expect(result.document.cues[0]).toMatchObject({ startMs: 200, endMs: 500 });
    expect(result.document.cues[0].words[0]).toEqual(source.words[0]);
    expect(result.notices).toEqual([]);
  });

  it("merges a group with no silence and names it in a notice", () => {
    const source = cueFromWords("merge", ["one", "two", "three", "four"], 0, 100);
    const result = successful([source], 2, 1_000);
    expect(result.document.cues).toHaveLength(1);
    expect(result.document.cues[0].text).toBe("one two three four");
    expect(result.document.cues[0].endMs - result.document.cues[0].startMs).toBe(400);
    expect(result.notices).toHaveLength(1);
    expect(result.notices[0].code).toBe("REGROUP_MERGED_SHORT_GROUP");
    expect(result.notices[0].message).toContain("one two");
  });

  it("allows a named auto merge past four words when no silence exists", () => {
    const words = Array.from({ length: 9 }, (_, index) => `w${index + 1}`);
    const result = successful([cueFromWords("auto-merge", words, 0, 100)], "auto", 900);
    expect(result.document.cues.map((cue) => cue.words.length)).toEqual([4, 5]);
    expect(result.notices[0].code).toBe("REGROUP_MERGED_SHORT_GROUP");
    expect(result.notices[0].message).toContain("w9");
  });

  it("pads a lone short group when duration allows, else returns REGROUPING_IMPOSSIBLE", () => {
    const source = cueFromWords("lone", ["word"], 0, 100);
    const padded = successful([source], 2, 1_000);
    expect(padded.document.cues[0].endMs).toBe(300);
    expect(padded.document.cues[0].words[0].endMs).toBe(100);

    const impossible = regroupCues(createProjectDocument({ cues: [source] }), 2, {
      videoDurationMs: 100,
    });
    expect(impossible).toEqual({ ok: false, error: "REGROUPING_IMPOSSIBLE" });
  });

  it("trims a 5 ms group-boundary overlap on the earlier non-manual word", () => {
    const source = cueFromWords("trim", ["one", "two", "three", "four"], 0, 300);
    source.words[2] = { ...source.words[2], startMs: 595, endMs: 895 };
    source.words[3] = { ...source.words[3], startMs: 895, endMs: 1_195 };
    source.endMs = 1_195;
    const result = successful([source], 2, 2_000);
    expect(result.document.cues[0].words[1].endMs).toBe(595);
    expect(result.document.cues[1].words[0].startMs).toBe(595);
    expect(result.notices[0]).toMatchObject({
      code: "REGROUP_TRIMMED_OVERLAPS",
      message: expect.stringContaining("5 ms"),
    });
  });

  it("trims 50 ms and 300 ms boundaries without moving other words", () => {
    for (const overlap of [50, 300]) {
      const source = cueFromWords("big-trim", ["one", "two", "three", "four"], 0, 500);
      source.words[2] = {
        ...source.words[2],
        startMs: 1_000 - overlap,
        endMs: 1_500 - overlap,
      };
      source.words[3] = {
        ...source.words[3],
        startMs: 1_500 - overlap,
        endMs: 2_000 - overlap,
      };
      source.endMs = source.words[3].endMs;
      const result = successful([source], 2, 3_000);
      expect(result.document.cues[0].words[1].endMs).toBe(1_000 - overlap);
      expect(result.document.cues[0].words[0]).toEqual(source.words[0]);
      expect(result.document.cues[1].words[1]).toEqual(source.words[3]);
      expect(result.notices[0].message).toContain(`${overlap} ms`);
    }
  });

  it("never trims manual words; both-manual overlap is a typed error", () => {
    const provider = cueFromWords("manual-left", ["one", "two", "three", "four"], 0, 500);
    provider.words[2] = { ...provider.words[2], startMs: 950, endMs: 1_450 };
    provider.words[3] = { ...provider.words[3], startMs: 1_450, endMs: 1_950 };
    provider.endMs = 1_950;
    const laterManual = successful([
      { ...provider, words: provider.words.map((word, index) => index === 2
        ? { ...word, timingSource: "manual" }
        : word) },
    ], 2, 3_000);
    expect(laterManual.document.cues[0].words[1].endMs).toBe(950);
    expect(laterManual.document.cues[1].words[0].timingSource).toBe("manual");

    const earlierManual = successful([
      { ...provider, words: provider.words.map((word, index) => index === 1
        ? { ...word, timingSource: "manual" }
        : word) },
    ], 2, 3_000);
    expect(earlierManual.document.cues[0].words[1]).toEqual({
      ...provider.words[1],
      timingSource: "manual",
    });
    expect(earlierManual.document.cues[1].words[0].startMs).toBe(provider.words[1].endMs);

    const bothManual = regroupCues(createProjectDocument({
      cues: [{
        ...provider,
        words: provider.words.map((word, index) =>
          index === 1 || index === 2 ? { ...word, timingSource: "manual" } : word),
      }],
    }), 2, { videoDurationMs: 3_000 });
    expect(bothManual).toEqual({ ok: false, error: "OVERLAPPING_CUES" });
  });

  it("trims an aligned boundary exactly like a provider boundary", () => {
    const source = cueFromWords("aligned-trim", ["one", "two", "three", "four"], 0, 400);
    source.words[1] = { ...source.words[1], timingSource: "aligned" };
    source.words[2] = { ...source.words[2], startMs: 795, endMs: 1_195 };
    source.words[3] = { ...source.words[3], startMs: 1_195, endMs: 1_595 };
    source.endMs = 1_595;
    const result = successful([source], 2, 2_500);
    expect(result.document.cues[0].words[1].endMs).toBe(795);
    expect(result.document.cues[0].words[1].timingSource).toBe("aligned");
    expect(result.notices[0].code).toBe("REGROUP_TRIMMED_OVERLAPS");
  });

  it("leaves overlaps inside one group untouched", () => {
    const source = cueFromWords("inside", ["one", "two", "three", "four"], 0, 300);
    source.words[1] = { ...source.words[1], startMs: 100, endMs: 400 };
    const result = successful([source], 4, 2_000);
    expect(result.document.cues[0].words[1]).toEqual(source.words[1]);
    expect(result.notices).toEqual([]);
  });

  it("undo restores boundary word times after a trim", () => {
    const source = cueFromWords("trim-undo", ["one", "two", "three", "four"], 0, 400);
    source.words[2] = { ...source.words[2], startMs: 750, endMs: 1_150 };
    source.words[3] = { ...source.words[3], startMs: 1_150, endMs: 1_550 };
    source.endMs = 1_550;
    const initial = {
      ...createCaptionEditorState(createProjectDocument({ cues: [source] })),
      videoDurationMs: 2_000,
    };
    const applied = captionEditorReducer(initial, { type: "regroupCues", mode: 2 });
    expect(applied.notice?.code).toBe("REGROUP_TRIMMED_OVERLAPS");
    expect(applied.present.cues[0].words[1].endMs).toBe(750);
    const undone = captionEditorReducer(applied, { type: "undo" });
    expect(undone.present.cues).toEqual(initial.present.cues);
  });

  it("undoes padding, merges and trims exactly", () => {    const source = cueFromWords("undo", ["one", "two", "three", "four"], 0, 100);
    const initial = {
      ...createCaptionEditorState(createProjectDocument({ cues: [source] })),
      videoDurationMs: 1_000,
    };
    const applied = captionEditorReducer(initial, { type: "regroupCues", mode: 2 });
    expect(applied.present.cues).not.toEqual(initial.present.cues);
    const undone = captionEditorReducer(applied, { type: "undo" });
    expect(undone.present.cues).toEqual(initial.present.cues);
  });
});

describe("provenance and repeated switching", () => {
  it("preserves every word field through every mode and undo", () => {
    const captions: TranscriptionCaption[] = [{
      s: 0,
      e: 3,
      t: "w1 w2 w3 w4 w5 w6 w7 w8",
      timingSource: "model",
      words: Array.from({ length: 8 }, (_, index) => ({
        text: `w${index + 1}`,
        start: index * 0.35,
        end: index * 0.35 + 0.3,
      })),
    }];
    let state: CaptionEditorState = {
      ...createCaptionEditorState(createProjectDocument({
        cues: fromTranscriptionResult(captions, (() => {
          let next = 0;
          return () => `cue-${++next}`;
        })()),
      })),
      videoDurationMs: 5_000,
    };
    state = captionEditorReducer(state, {
      type: "applyAlignment",
      source: captions,
      words: Array.from({ length: 8 }, (_, index) => ({
        id: `c1w${index + 1}`,
        start: index * 0.35,
        end: index * 0.35 + 0.3,
      })),
    });
    const aligned = wordIdentity(state.present.cues);
    for (const mode of [2, 3, "auto", 5, 2] as const) {
      const before = wordIdentity(state.present.cues);
      state = captionEditorReducer(state, { type: "regroupCues", mode });
      expect(wordIdentity(state.present.cues)).toEqual(before);
    }
    const undone = captionEditorReducer(state, { type: "undo" });
    expect(wordIdentity(undone.present.cues)).toEqual(
      wordIdentity(captionEditorReducer(undone, { type: "redo" }).present.cues),
    );
    expect(aligned.every((word) => word.timingSource === "aligned")).toBe(true);
  });

  it("is idempotent and keeps selection and overrides", () => {
    const source = cueFromWords("source", ["one", "two", "three", "four", "five", "six"], 0, 300);
    const document = createProjectDocument({
      cues: [source],
      selectedCueId: source.id,
    });
    const first = regroupCues(document, 3, { videoDurationMs: 5_000 });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.notices).toEqual([]);
    const second = regroupCues(first.document, 3, { videoDurationMs: 5_000 });
    expect(second.ok && second.changed).toBe(false);
    if (!second.ok) return;
    expect(second.document.cues).toEqual(first.document.cues);
    expect(second.notices).toEqual([]);
    const selected = second.document.cues.find(
      (cue) => cue.id === second.document.selectedCueId,
    );
    expect(selected?.words.some((word) => word.id === source.words[0].id)).toBe(true);
  });

  it("clears original cue timing and clones overrides", () => {
    const source = cueFromWords("source", ["one", "two", "three"], 0, 300);
    source.originalTiming = { startMs: 0, endMs: 900 };
    source.highlightOverride = {
      ...createProjectDocument().highlight,
      mode: "sweep",
      activeWordBox: { ...createProjectDocument().highlight.activeWordBox },
    };
    source.wordTimingOverride = { offsetMs: 120, speed: 0.9 };
    const result = successful([source], 2, 2_000);
    expect(result.document.cues[0].originalTiming).toBeUndefined();
    expect(result.document.cues[0].highlightOverride).toEqual(source.highlightOverride);
    expect(result.document.cues[0].highlightOverride).not.toBe(source.highlightOverride);
    expect(result.document.cues[0].wordTimingOverride).toEqual(source.wordTimingOverride);
    expect(result.document.cues[0].wordTimingOverride).not.toBe(source.wordTimingOverride);
  });
});

describe("golden fixture", () => {
  const golden = JSON.parse(fs.readFileSync(
    path.resolve("workers/aligner/tests/fixtures/golden_words.json"),
    "utf8",
  )) as {
    audio_duration_s: number;
    words: Array<{ caption: number; text: string; start: number; end: number }>;
  };

  function goldenCues(limit = golden.words.length): CaptionCue[] {
    const byCaption = new Map<number, typeof golden.words>();
    for (const word of golden.words.slice(0, limit)) {
      const group = byCaption.get(word.caption) ?? [];
      group.push(word);
      byCaption.set(word.caption, group);
    }
    const captions: TranscriptionCaption[] = [...byCaption.values()].map((group) => ({
      s: group[0].start,
      e: group[group.length - 1].end,
      t: group.map((word) => word.text).join(" "),
      timingSource: "model",
      words: group.map((word) => ({ text: word.text, start: word.start, end: word.end })),
    }));
    let sequence = 0;
    return fromTranscriptionResult(captions, () => `golden-${++sequence}`);
  }

  it.each([200, 198] as const)("keeps all %i words and exact cue coverage", (limit) => {
    const source = createProjectDocument({ cues: goldenCues(limit) });
    const input = wordIdentity(source.cues);
    const histograms: Record<string, Record<string, number>> = {};
    for (const mode of ["auto", 2, 3, 4, 5] as const) {
      const result = regroupCues(source, mode, {
        videoDurationMs: Math.round(golden.audio_duration_s * 1_000),
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(wordIdentity(result.document.cues)).toEqual(input);
      expect(result.notices.filter((notice) => notice.code === "REGROUP_TRIMMED_OVERLAPS"))
        .toEqual([]);
      histograms[String(mode)] = histogram(result.document.cues);
      for (const cue of result.document.cues) {
        expect(cue.startMs).toBe(Math.min(...cue.words.map((word) => word.startMs)));
        expect(cue.endMs).toBeGreaterThanOrEqual(
          Math.max(...cue.words.map((word) => word.endMs)),
        );
      }
    }
    const expected = limit === 200
      ? {
          auto: { 1: 7, 2: 6, 3: 3, 4: 43 },
          2: { 1: 2, 2: 97, 4: 1 },
          3: { 2: 1, 3: 66 },
          4: { 1: 1, 3: 1, 4: 49 },
          5: { 1: 1, 4: 1, 5: 39 },
        }
      : {
          auto: { 1: 6, 2: 6, 3: 4, 4: 42 },
          2: { 1: 2, 2: 96, 4: 1 },
          3: { 3: 66 },
          4: { 1: 2, 4: 49 },
          5: { 4: 2, 5: 38 },
        };
    expect(histograms).toEqual(expected);
    console.info("REGROUP_HISTOGRAMS", JSON.stringify(histograms));
  });
});

describe("limits and rules", () => {
  it("documents the current thresholds without the deleted 600 ms target", () => {
    expect(REGROUPING_RULES).toEqual({
      autoMaximumWords: 4,
      providerBreakGapMs: 350,
      hardSilentGapMs: 1_000,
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
    expect(result.ok).toBe(true);
    expect(performance.now() - startedAt).toBeLessThan(250);
  });
});
