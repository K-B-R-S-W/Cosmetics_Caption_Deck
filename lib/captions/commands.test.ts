import { describe, expect, it } from "vitest";

import {
  CAPTION_HISTORY_LIMIT,
  captionEditorReducer,
  createCaptionEditorState,
  getHistoryShortcut,
  isTimingOnlyCommand,
  regroupNotice,
  type CaptionCommand,
  type CaptionEditorState,
} from "./commands";
import { regroupCues } from "./regroup";
import {
  DEFAULT_HIGHLIGHT_SETTINGS,
  createProjectDocument,
  recalculateApproximateWords,
  toRenderCaptions,
  type CaptionCue,
} from "./document";
import { DEFAULT_CAPTION_TRANSITION } from "./transitions";
import { configurationFromTemplate, getBuiltinCaptionTemplate } from "./templates";

function cue(
  id: string,
  startMs: number,
  endMs: number,
  text = id,
): CaptionCue {
  return recalculateApproximateWords({
    id,
    startMs,
    endMs,
    text,
    words: [],
  }, {}, (() => {
    let index = 0;
    return () => `${id}-word-${++index}`;
  })());
}

function state(cues: CaptionCue[] = [cue("cue-1", 0, 1_000, "Original text")]) {
  return createCaptionEditorState(createProjectDocument({ cues }));
}

function reduce(
  current: CaptionEditorState,
  ...commands: CaptionCommand[]
): CaptionEditorState {
  return commands.reduce(captionEditorReducer, current);
}

describe("playhead policy for timing commands", () => {
  it.each([
    { type: "moveCue", cueId: "cue-1", deltaMs: 30 },
    { type: "resizeCue", cueId: "cue-1", edge: "end", timeMs: 1_200 },
    { type: "nudgeCue", cueId: "cue-1", deltaMs: -30 },
    { type: "setCueTiming", cueId: "cue-1", startMs: 100, endMs: 900 },
    { type: "resetCueTiming", cueId: "cue-1" },
    { type: "shiftCues", cueIds: ["cue-1"], deltaMs: 30 },
    { type: "stretchCues", firstCueId: "cue-1", lastCueId: "cue-1", newStartMs: 0, newEndMs: 1_100 },
    { type: "resetCuesTiming", cueIds: ["cue-1"] },
    { type: "setWordTiming", cueId: "cue-1", wordId: "cue-1-word-1", edit: { startMs: 0, endMs: 400 } },
    { type: "resetCueWordTimes", cueId: "cue-1" },
    { type: "setCueWordTiming", cueId: "cue-1", wordTiming: { offsetMs: 0, speed: 1 } },
    { type: "resetCueWordTiming", cueId: "cue-1" },
  ] as CaptionCommand[])("keeps the playhead for $type", (command) => {
    expect(isTimingOnlyCommand(command)).toBe(true);
  });

  it.each([
    { type: "splitCue", cueId: "cue-1", playheadMs: 500, newCueId: "cue-2", newWordIdPrefix: "w" },
    { type: "mergeWithNext", cueId: "cue-1" },
    { type: "duplicateCue", cueId: "cue-1", newCueId: "cue-2", newWordIdPrefix: "w" },
    { type: "addCue", playheadMs: 0, cueId: "cue-2", wordId: "w" },
    { type: "deleteCue", cueId: "cue-1" },
  ] as CaptionCommand[])("still seeks for structural command $type", (command) => {
    expect(isTimingOnlyCommand(command)).toBe(false);
  });
});

describe("caption command history", () => {
  it("freezes every word on the first manual edit and coalesces one interaction", () => {
    const source = cue("cue-1", 0, 1_000, "one two");
    source.words = source.words.map((word) => ({ ...word, timingSource: "provider" }));
    const first = reduce(state([source]),
      { type: "setWordTiming", cueId: source.id, wordId: source.words[0].id,
        edit: { type: "resize-end", timeMs: 450 }, interactionId: "drag" },
      { type: "setWordTiming", cueId: source.id, wordId: source.words[0].id,
        edit: { type: "resize-end", timeMs: 460 }, interactionId: "drag" },
    );
    expect(first.past).toHaveLength(1);
    expect(first.present.cues[0].words.every((word) => word.timingSource === "manual")).toBe(true);
    expect(first.present.cues[0].words[0].endMs).toBe(460);
    const undone = captionEditorReducer(first, { type: "undo" });
    expect(undone.present.cues[0].words.every((word) => word.timingSource === "provider")).toBe(true);
    expect(captionEditorReducer(undone, { type: "redo" }).present.cues[0].words[0].endMs).toBe(460);
  });

  it("resets manual words evenly and no-ops when no manual timing exists", () => {
    const source = cue("cue-1", 0, 1_000, "one two");
    source.words = source.words.map((word, index) => ({
      ...word,
      startMs: index === 0 ? 0 : 700,
      endMs: index === 0 ? 600 : 1_000,
      timingSource: "manual",
    }));
    const reset = reduce(state([source]), { type: "resetCueWordTimes", cueId: source.id });
    expect(reset.present.cues[0].words.map((word) => [word.startMs, word.endMs, word.timingSource]))
      .toEqual([[0, 500, "approximate"], [500, 1_000, "approximate"]]);
    expect(reset.past).toHaveLength(1);
    expect(reduce(state(), { type: "resetCueWordTimes", cueId: "cue-1" }).past).toHaveLength(0);
  });

  it("rejects an invalid manual word edit without changing the document", () => {
    const initial = state([cue("cue-1", 0, 1_000, "one two")]);
    const rejected = reduce(initial, { type: "setWordTiming", cueId: "cue-1",
      wordId: initial.present.cues[0].words[0].id, edit: { type: "move", deltaMs: -1 } });
    expect(rejected.present).toBe(initial.present);
    expect(rejected.notice?.code).toBe("WORD_EDIT_REJECTED");
  });

  it.each([
    ["ක්‍රියාත්මකව", "ක්‍රියාත්මකම"],
    ["English words", "English edits"],
    ["සිංහල mixed", "සිංහල edited"],
  ])("keeps manual timing for same-token typo fixes: %s", (before, after) => {
    const source = cue("cue-1", 0, 1_000, before);
    source.words = source.words.map((word) => ({ ...word, timingSource: "manual" }));
    const timing = source.words.map((word) => [word.startMs, word.endMs]);
    const edited = reduce(state([source]), { type: "updateCueText", cueId: source.id,
      text: after, at: 1 });
    expect(edited.present.cues[0].words.map((word) => [word.startMs, word.endMs])).toEqual(timing);
    expect(edited.present.cues[0].words.every((word) => word.timingSource === "manual")).toBe(true);
  });

  it("resets manual timing when token count changes and returns a notice", () => {
    const source = cue("cue-1", 0, 1_000, "one two");
    source.words = source.words.map((word) => ({ ...word, timingSource: "manual" }));
    const edited = reduce(state([source]), { type: "updateCueText", cueId: source.id,
      text: "one added two", at: 1 });
    expect(edited.notice?.code).toBe("WORD_TIMING_RESET_AFTER_TEXT_EDIT");
    expect(edited.present.cues[0].words.every((word) => word.timingSource === "approximate"))
      .toBe(true);
    expect(edited.present.cues[0].words.map((word) => word.text)).toEqual(["one", "added", "two"]);
  });
  it("sets, coalesces, undoes, redoes and resets word timing", () => {
    const initial = state();
    const first = reduce(initial,
      { type: "setGlobalWordTiming", wordTiming: { offsetMs: 100, speed: 0.8 }, interactionId: "drag" },
      { type: "setGlobalWordTiming", wordTiming: { offsetMs: 120, speed: 0.8 }, interactionId: "drag" },
    );
    expect(first.past).toHaveLength(1);
    expect(first.present.wordTiming).toEqual({ offsetMs: 120, speed: 0.8 });
    const undone = captionEditorReducer(first, { type: "undo" });
    expect(undone.present.wordTiming).toEqual({ offsetMs: 0, speed: 1 });
    expect(captionEditorReducer(undone, { type: "redo" }).present.wordTiming)
      .toEqual({ offsetMs: 120, speed: 0.8 });

    const selected = reduce(initial,
      { type: "setCueWordTiming", cueId: "cue-1", wordTiming: { offsetMs: 50.4, speed: 0.836 } },
    );
    expect(selected.present.cues[0].wordTimingOverride).toEqual({ offsetMs: 50, speed: 0.84 });
    const reset = captionEditorReducer(selected, { type: "resetCueWordTiming", cueId: "cue-1" });
    expect(reset.present.cues[0].wordTimingOverride).toBeUndefined();
    expect(captionEditorReducer(initial, { type: "resetCueWordTiming", cueId: "cue-1" }).past)
      .toHaveLength(0);
  });

  it("preserves word timing overrides through load, SRT import, split, duplicate and merge", () => {
    const source = cue("cue-1", 0, 1_000, "one two");
    source.wordTimingOverride = { offsetMs: 100, speed: 0.8 };
    const loaded = reduce(state([]), { type: "loadTranscription", cues: [source] });
    expect(loaded.present.cues[0].wordTimingOverride).toEqual(source.wordTimingOverride);
    expect(loaded.present.cues[0].wordTimingOverride).not.toBe(source.wordTimingOverride);
    const split = reduce(loaded, { type: "splitCue", cueId: "cue-1", playheadMs: 500,
      newCueId: "cue-2", newWordIdPrefix: "split" });
    expect(split.present.cues.map((item) => item.wordTimingOverride)).toEqual([
      source.wordTimingOverride, source.wordTimingOverride,
    ]);
    const merged = reduce(split, { type: "mergeWithNext", cueId: "cue-1" });
    expect(merged.present.cues[0].wordTimingOverride).toEqual(source.wordTimingOverride);

    const duplicateSource = cue("cue-a", 0, 600, "one");
    duplicateSource.wordTimingOverride = { offsetMs: -50, speed: 1.1 };
    const duplicated = reduce(state([duplicateSource]),
      { type: "setVideoDuration", durationMs: 2_000 },
      { type: "duplicateCue", cueId: "cue-a", newCueId: "copy", newWordIdPrefix: "copy-word" });
    expect(duplicated.present.cues.find((item) => item.id === "copy")?.wordTimingOverride)
      .toEqual(duplicateSource.wordTimingOverride);

    const imported = reduce(state(), { type: "importSrt", cues: [source] });
    const deleted = reduce(imported, { type: "deleteCue", cueId: source.id });
    expect(captionEditorReducer(deleted, { type: "undo" }).present.cues[0].wordTimingOverride)
      .toEqual(source.wordTimingOverride);
  });

  it("preserves manual words through boundary split, merge, duplicate and delete undo", () => {
    const source = cue("manual", 0, 1_000, "one two");
    source.words = source.words.map((word) => ({ ...word, timingSource: "manual" }));
    const initialWords = structuredClone(source.words);
    const split = reduce(state([source]), { type: "splitCue", cueId: source.id,
      playheadMs: 500, newCueId: "right", newWordIdPrefix: "right-word" });
    expect(split.present.cues.flatMap((item) => item.words)).toEqual(initialWords);
    const merged = reduce(split, { type: "mergeWithNext", cueId: source.id });
    expect(merged.present.cues[0].words).toEqual(initialWords);

    const duplicated = reduce(state([source]),
      { type: "setVideoDuration", durationMs: 2_000 },
      { type: "duplicateCue", cueId: source.id, newCueId: "copy", newWordIdPrefix: "copy" });
    const copy = duplicated.present.cues.find((item) => item.id === "copy")!;
    expect(copy.words.every((word) => word.timingSource === "manual")).toBe(true);
    expect(copy.words.map((word) => [word.startMs, word.endMs])).toEqual([[1_000, 1_500], [1_500, 2_000]]);
    const deleted = reduce(duplicated, { type: "deleteCue", cueId: source.id });
    expect(captionEditorReducer(deleted, { type: "undo" }).present.cues
      .find((item) => item.id === source.id)?.words).toEqual(initialWords);
  });

  it("makes single-cue and range move/resize mappings identical for provider and manual words", () => {
    for (const timingSource of ["provider", "manual"] as const) {
      const source = cue(`cue-${timingSource}`, 1_000, 2_000, "one two");
      source.words = source.words.map((word) => ({ ...word, timingSource }));
      const base = reduce(state([source]), { type: "setVideoDuration", durationMs: 4_000 });
      const moved = reduce(base, { type: "moveCue", cueId: source.id, deltaMs: 200 });
      const rangeMoved = reduce(base, { type: "shiftCues", cueIds: [source.id], deltaMs: 200 });
      expect(moved.present.cues[0].words).toEqual(rangeMoved.present.cues[0].words);
      const nudged = reduce(base, { type: "nudgeCue", cueId: source.id, deltaMs: 30 });
      const rangeNudged = reduce(base, { type: "shiftCues", cueIds: [source.id], deltaMs: 30 });
      expect(nudged.present.cues[0].words).toEqual(rangeNudged.present.cues[0].words);
      const resized = reduce(base, { type: "setCueTiming", cueId: source.id,
        startMs: 1_100, endMs: 2_300 });
      const rangeResized = reduce(base, { type: "stretchCues", firstCueId: source.id,
        lastCueId: source.id, newStartMs: 1_100, newEndMs: 2_300 });
      expect(resized.present.cues[0].words).toEqual(rangeResized.present.cues[0].words);
      const edgeResized = reduce(base, { type: "resizeCue", cueId: source.id,
        edge: "end", timeMs: 2_300 });
      const rangeEdgeResized = reduce(base, { type: "stretchCues", firstCueId: source.id,
        lastCueId: source.id, newStartMs: 1_000, newEndMs: 2_300 });
      expect(edgeResized.present.cues[0].words).toEqual(rangeEdgeResized.present.cues[0].words);
      const reset = reduce(resized, { type: "resetCueTiming", cueId: source.id });
      expect(reset.present.cues[0].words.map((word) => [word.startMs, word.endMs]))
        .toEqual(source.words.map((word) => [word.startMs, word.endMs]));
    }
  });

  it("combines a range retime, cue highlight override and render-only word timing", () => {
    const source = cue("cue-1", 0, 1_000, "one two");
    const shifted = reduce(state([source]),
      { type: "setVideoDuration", durationMs: 2_000 },
      { type: "shiftCues", cueIds: [source.id], deltaMs: 100 },
      { type: "setCueHighlight", cueId: source.id,
        highlight: { ...DEFAULT_HIGHLIGHT_SETTINGS, mode: "sweep" } },
      { type: "setCueWordTiming", cueId: source.id,
        wordTiming: { offsetMs: 200, speed: 0.8 } },
    );
    const storedWords = structuredClone(shifted.present.cues[0].words);
    const rendered = toRenderCaptions(shifted.present)[0];
    expect(rendered.highlight?.mode).toBe("sweep");
    expect(rendered.words).toEqual([
      { text: "one", start: 0.3, end: 0.925 },
      { text: "two", start: 0.925, end: 1.1 },
    ]);
    expect(shifted.present.cues[0].words).toEqual(storedWords);
  });

  it("rejects out-of-range word timing without changing the document", () => {
    const initial = state();
    const rejected = reduce(initial, {
      type: "setGlobalWordTiming",
      wordTiming: { offsetMs: 501, speed: 1 },
    });
    expect(rejected.present).toBe(initial.present);
    expect(rejected.notice?.code).toBe("WORD_TIMING_INVALID");
  });
  it("sets, coalesces, undoes, redoes, resets, and no-ops a cue highlight override", () => {
    const initial = state();
    const first = { ...DEFAULT_HIGHLIGHT_SETTINGS, mode: "sweep" as const, featherEm: 0.1 };
    const second = { ...first, featherEm: 0.2 };
    const changed = reduce(initial,
      { type: "setCueHighlight", cueId: "cue-1", highlight: first, interactionId: "drag" },
      { type: "setCueHighlight", cueId: "cue-1", highlight: second, interactionId: "drag" },
    );
    expect(changed.past).toHaveLength(1);
    expect(changed.present.cues[0].highlightOverride).toEqual(second);
    const undone = captionEditorReducer(changed, { type: "undo" });
    expect(undone.present.cues[0].highlightOverride).toBeUndefined();
    const redone = captionEditorReducer(undone, { type: "redo" });
    expect(redone.present.cues[0].highlightOverride).toEqual(second);
    const reset = captionEditorReducer(redone, { type: "resetCueHighlight", cueId: "cue-1" });
    expect(reset.present.cues[0].highlightOverride).toBeUndefined();
    const noOp = captionEditorReducer(initial, { type: "resetCueHighlight", cueId: "cue-1" });
    expect(noOp.past).toHaveLength(0);
  });

  it("preserves highlight overrides through load, split and duplicate and keeps the first on merge", () => {
    const highlightOverride = { ...DEFAULT_HIGHLIGHT_SETTINGS, mode: "sweep" as const };
    const source = cue("cue-1", 0, 1_000, "one two");
    source.highlightOverride = highlightOverride;
    const loaded = reduce(state([]), { type: "loadTranscription", cues: [source] });
    expect(loaded.present.cues[0].highlightOverride).toEqual(highlightOverride);
    expect(loaded.present.cues[0].highlightOverride).not.toBe(highlightOverride);
    const split = reduce(loaded, { type: "splitCue", cueId: "cue-1", playheadMs: 500,
      newCueId: "cue-2", newWordIdPrefix: "split" });
    expect(split.present.cues.map((item) => item.highlightOverride)).toEqual([
      highlightOverride, highlightOverride,
    ]);
    const merged = reduce(split, { type: "mergeWithNext", cueId: "cue-1" });
    expect(merged.present.cues[0].highlightOverride).toEqual(highlightOverride);
    const duplicated = reduce(merged, { type: "setVideoDuration", durationMs: 3_000 },
      { type: "duplicateCue", cueId: "cue-1", newCueId: "copy", newWordIdPrefix: "copy-word" });
    expect(duplicated.present.cues.find((item) => item.id === "copy")?.highlightOverride)
      .toEqual(highlightOverride);
  });

  it("preserves imported cue overrides and removes them with their deleted cue", () => {
    const imported = cue("imported", 0, 1_000, "Imported cue");
    imported.highlightOverride = { ...DEFAULT_HIGHLIGHT_SETTINGS, mode: "sweep" };
    const loaded = reduce(state(), { type: "importSrt", cues: [imported] });
    expect(loaded.present.cues[0].highlightOverride).toEqual(imported.highlightOverride);
    const deleted = reduce(loaded, { type: "deleteCue", cueId: imported.id });
    expect(deleted.present.cues).toEqual([]);
    expect(captionEditorReducer(deleted, { type: "undo" }).present.cues[0].highlightOverride)
      .toEqual(imported.highlightOverride);
  });
  it("sets and resets a selected cue position as undoable edits", () => {
    const initial = state();
    const position = { x: 0.2, y: 0.4, clampToFrame: false, snapToSafeZone: true };
    const positioned = reduce(initial, {
      type: "setCuePosition",
      cueId: "cue-1",
      position,
    });
    expect(positioned.present.cues[0].positionOverride).toEqual(position);
    expect(captionEditorReducer(positioned, { type: "undo" }).present).toEqual(initial.present);

    const reset = reduce(positioned, { type: "resetCuePosition", cueId: "cue-1" });
    expect(reset.present.cues[0].positionOverride).toBeUndefined();
    expect(captionEditorReducer(reset, { type: "undo" }).present.cues[0].positionOverride)
      .toEqual(position);
  });
  it("undoes and redoes exact text and timing with stable IDs", () => {
    const initial = state();
    const edited = reduce(initial, {
      type: "updateCueText",
      cueId: "cue-1",
      text: "Updated text",
      at: 100,
    });
    const undone = captionEditorReducer(edited, { type: "undo" });
    const redone = captionEditorReducer(undone, { type: "redo" });

    expect(undone.present.cues).toEqual(initial.present.cues);
    expect(redone.present.cues).toEqual(edited.present.cues);
    expect(redone.present.cues[0].id).toBe("cue-1");
    expect(redone.present.cues[0].startMs).toBe(0);
    expect(redone.present.cues[0].endMs).toBe(1_000);
  });

  it("loads a transcription as one undoable command", () => {
    const initial = state();
    const loaded = captionEditorReducer(initial, {
      type: "loadTranscription",
      cues: [cue("loaded-1", 1_100, 2_000)],
    });

    expect(loaded.past).toHaveLength(1);
    expect(loaded.present.cues[0].id).toBe("loaded-1");
    expect(captionEditorReducer(loaded, { type: "undo" }).present).toEqual(
      initial.present,
    );
  });

  it("imports an SRT as one undoable replacement", () => {
    const initial = reduce(state([cue("old", 0, 500, "old")]), {
      type: "setVideoDuration",
      durationMs: 2_000,
    });
    const importedCues = [cue("srt-1", 500, 1_000, "අලුත්")];
    const imported = captionEditorReducer(initial, {
      type: "importSrt",
      cues: importedCues,
    });

    expect(imported.present.cues).toEqual(importedCues);
    expect(imported.past).toHaveLength(1);
    expect(captionEditorReducer(imported, { type: "undo" }).present.cues)
      .toEqual(initial.present.cues);
  });

  it("coalesces same-cue text edits within one second", () => {
    const edited = reduce(
      state(),
      { type: "updateCueText", cueId: "cue-1", text: "A", at: 100 },
      { type: "updateCueText", cueId: "cue-1", text: "AB", at: 900 },
    );
    const later = captionEditorReducer(edited, {
      type: "updateCueText",
      cueId: "cue-1",
      text: "ABC",
      at: 2_001,
    });

    expect(edited.past).toHaveLength(1);
    expect(captionEditorReducer(edited, { type: "undo" }).present.cues[0].text)
      .toBe("Original text");
    expect(later.past).toHaveLength(2);
  });

  it("rejects over-limit text without changing the document or history", () => {
    const initial = state();
    const rejected = captionEditorReducer(initial, {
      type: "updateCueText",
      cueId: "cue-1",
      text: "A".repeat(101),
      at: 100,
    });

    expect(rejected.present).toBe(initial.present);
    expect(rejected.past).toEqual(initial.past);
    expect(rejected.notice).toEqual({
      code: "CAPTION_TEXT_TOO_LONG",
      message: "Shorten this caption to 200 Unicode code points and 100 grapheme clusters or fewer.",
    });
  });

  it("rejects a deliberate merge whose combined text exceeds the limit", () => {
    const initial = state([
      cue("first", 0, 1_000, "A".repeat(60)),
      cue("second", 1_000, 2_000, "B".repeat(60)),
    ]);
    const rejected = captionEditorReducer(initial, {
      type: "mergeWithNext",
      cueId: "first",
    });
    expect(rejected.present).toBe(initial.present);
    expect(rejected.notice?.code).toBe("CAPTION_TEXT_TOO_LONG");
  });

  it("loads every imported cue unchanged and leaves over-limit cues flagged", () => {
    const initial = state();
    const overLimitText = "A".repeat(101);
    const importedCues = [
      cue("normal", 0, 1_000, "unchanged"),
      cue("too-long", 1_000, 2_000, overLimitText),
    ];
    const imported = captionEditorReducer(initial, {
      type: "importSrt",
      cues: importedCues,
    });

    expect(imported.present.cues.map((item) => item.text)).toEqual([
      "unchanged",
      overLimitText,
    ]);
    expect(imported.present.cues[1].text).toHaveLength(overLimitText.length);
    expect(imported.notice).toBeNull();
    expect(imported.past).toHaveLength(1);
  });

  it("loads an over-limit transcription cue without modifying other cues", () => {
    const overLimitText = "A".repeat(101);
    const loaded = captionEditorReducer(state(), {
      type: "loadTranscription",
      cues: [
        cue("normal", 0, 1_000, "Normal cue"),
        cue("flagged", 1_000, 2_000, overLimitText),
      ],
    });

    expect(loaded.present.cues[0].text).toBe("Normal cue");
    expect(loaded.present.cues[1].text).toBe(overLimitText);
    expect(loaded.present.cues[1].words.map((word) => word.text).join(" "))
      .toBe(overLimitText);
  });

  it("rejects an invalid transcription without changing the document", () => {
    const initial = state();
    const rejected = captionEditorReducer(initial, {
      type: "loadTranscription",
      cues: [cue("bad", -1, 1_000)],
    });

    expect(rejected.present).toBe(initial.present);
    expect(rejected.past).toEqual([]);
    expect(rejected.notice?.code).toBe("START_NEGATIVE");
  });

  it("adds at the playhead inside a free gap", () => {
    const initial = reduce(state([cue("existing", 0, 1_000)]), {
      type: "setVideoDuration",
      durationMs: 4_000,
    });
    const added = captionEditorReducer(initial, {
      type: "addCue",
      playheadMs: 1_500,
      cueId: "added",
      wordId: "added-word",
    });

    expect(added.present.cues[1]).toMatchObject({
      id: "added",
      startMs: 1_500,
      endMs: 3_500,
    });
    expect(added.notice).toBeNull();
  });

  it("uses the nearest free gap when the playhead is occupied", () => {
    const initial = reduce(state([cue("existing", 1_000, 2_000)]), {
      type: "setVideoDuration",
      durationMs: 4_000,
    });
    const added = captionEditorReducer(initial, {
      type: "addCue",
      playheadMs: 1_500,
      cueId: "added",
      wordId: "added-word",
    });

    expect(added.present.cues.find((item) => item.id === "added")).toMatchObject({
      startMs: 0,
      endMs: 1_000,
    });
  });

  it("reports a notice when no 300 ms gap exists", () => {
    const initial = reduce(state([cue("full", 0, 1_000)]), {
      type: "setVideoDuration",
      durationMs: 1_000,
    });
    const rejected = captionEditorReducer(initial, {
      type: "addCue",
      playheadMs: 500,
      cueId: "added",
      wordId: "added-word",
    });

    expect(rejected.present).toBe(initial.present);
    expect(rejected.notice?.code).toBe("NO_AVAILABLE_GAP");
  });

  it("deletes and removes all cues as undoable commands", () => {
    const initial = state([
      cue("cue-1", 0, 1_000),
      cue("cue-2", 1_100, 2_000),
    ]);
    const deleted = captionEditorReducer(initial, {
      type: "deleteCue",
      cueId: "cue-1",
    });
    const removed = captionEditorReducer(deleted, { type: "removeAllCues" });

    expect(removed.present.cues).toEqual([]);
    expect(removed.past).toHaveLength(2);
    expect(captionEditorReducer(removed, { type: "undo" }).present.cues)
      .toEqual(deleted.present.cues);
  });

  it("keeps selection and zoom outside undo history", () => {
    const selected = reduce(
      state(),
      { type: "selectCue", cueId: "cue-1" },
      { type: "setTimelineZoom", timelineZoom: 2 },
      { type: "setSafeZone", safeZone: true },
    );
    const undone = captionEditorReducer(selected, { type: "undo" });

    expect(selected.past).toHaveLength(1);
    expect(undone.present.safeZone).toBe(false);
    expect(undone.present.selectedCueId).toBe("cue-1");
    expect(undone.present.timelineZoom).toBe(2);
  });

  it("records style, position, and safe-zone commands in history", () => {
    const initial = state();
    const changed = reduce(
      initial,
      {
        type: "setStyle",
        style: { ...initial.present.globalStyle, bold: false },
      },
      {
        type: "setPosition",
        position: {
          ...initial.present.position,
          x: 0.4,
          y: 0.6,
        },
      },
      { type: "setSafeZone", safeZone: true },
    );

    expect(changed.past).toHaveLength(3);
    expect(changed.present.globalStyle.bold).toBe(false);
    expect(changed.present.position).toEqual({
      x: 0.4,
      y: 0.6,
      clampToFrame: true,
      snapToSafeZone: false,
    });
    expect(changed.present.safeZone).toBe(true);
  });

  it("caps history at 200 snapshots", () => {
    let current = state();
    for (let index = 1; index <= CAPTION_HISTORY_LIMIT + 5; index += 1) {
      current = captionEditorReducer(current, {
        type: "setPosition",
        position: {
          ...current.present.position,
          x: 0.5,
          y: index / 1_000,
        },
      });
    }

    expect(current.past).toHaveLength(CAPTION_HISTORY_LIMIT);
  });

  it("rejects an out-of-range position without changing the document", () => {
    const initial = state();
    const result = captionEditorReducer(initial, {
      type: "setPosition",
      position: { ...initial.present.position, x: -0.01 },
    });

    expect(result.present).toBe(initial.present);
    expect(result.notice?.code).toBe("POSITION_OUT_OF_RANGE");
    expect(result.past).toEqual([]);
  });

  it("restores the exact placement policy and coordinates with undo", () => {
    const initial = state();
    const moved = captionEditorReducer(initial, {
      type: "setPosition",
      position: {
        x: 0.2,
        y: 0.3,
        clampToFrame: false,
        snapToSafeZone: true,
      },
    });

    expect(captionEditorReducer(moved, { type: "undo" }).present.position)
      .toEqual(initial.present.position);
    expect(moved.past).toHaveLength(1);
  });

  it("updates and resets highlight settings as undoable commands", () => {
    const initial = state();
    const changed = captionEditorReducer(initial, {
      type: "setHighlight",
      highlight: {
        ...initial.present.highlight,
        mode: "sweep",
        activeWordTextColor: "#123456",
        sweptColor: "#654321",
        direction: "rtl",
        featherEm: 0.25,
      },
    });
    const reset = captionEditorReducer(changed, { type: "resetHighlight" });

    expect(changed.present.highlight.activeWordTextColor).toBe("#123456");
    expect(changed.present.highlight).toMatchObject({
      mode: "sweep",
      sweptColor: "#654321",
      direction: "rtl",
      featherEm: 0.25,
    });
    expect(reset.present.highlight).toEqual(DEFAULT_HIGHLIGHT_SETTINGS);
    expect(reset.past).toHaveLength(2);
    expect(captionEditorReducer(changed, { type: "undo" }).present.highlight)
      .toEqual(initial.present.highlight);
    expect(captionEditorReducer(
      captionEditorReducer(changed, { type: "undo" }),
      { type: "redo" },
    ).present.highlight).toEqual(changed.present.highlight);
  });

  it("coalesces a highlight slider drag into one undo step", () => {
    const initial = state();
    const first = captionEditorReducer(initial, {
      type: "setHighlight",
      interactionId: "box-opacity-drag",
      highlight: {
        ...initial.present.highlight,
        activeWordBox: {
          ...initial.present.highlight.activeWordBox,
          opacity: 0.7,
        },
      },
    });
    const second = captionEditorReducer(first, {
      type: "setHighlight",
      interactionId: "box-opacity-drag",
      highlight: {
        ...first.present.highlight,
        activeWordBox: {
          ...first.present.highlight.activeWordBox,
          opacity: 0.6,
        },
      },
    });

    expect(second.past).toHaveLength(1);
    expect(captionEditorReducer(second, { type: "undo" }).present.highlight)
      .toEqual(initial.present.highlight);
  });

  it("rejects invalid highlight controls without changing the document", () => {
    const initial = state();
    const result = captionEditorReducer(initial, {
      type: "setHighlight",
      highlight: {
        ...initial.present.highlight,
        activeWordBox: {
          ...initial.present.highlight.activeWordBox,
          paddingEm: -0.1,
        },
      },
    });
    expect(result.present).toBe(initial.present);
    expect(result.notice?.code).toBe("HIGHLIGHT_SETTING_INVALID");
  });

  it("sets and resets global and selected-cue transitions with undo", () => {
    const cue = state().present.cues[0];
    const initial = createCaptionEditorState(createProjectDocument({
      cues: [cue],
      selectedCueId: cue.id,
    }));
    const transition = {
      effect: "soft-rise" as const,
      entranceDurationMs: 700,
      speed: 1.25,
    };
    const global = captionEditorReducer(initial, {
      type: "setGlobalTransition",
      transition,
    });
    const selected = captionEditorReducer(global, {
      type: "setCueTransition",
      cueId: cue.id,
      transition: { ...transition, effect: "glitch" },
    });
    const resetCue = captionEditorReducer(selected, {
      type: "resetCueTransition",
      cueId: cue.id,
    });
    const resetGlobal = captionEditorReducer(resetCue, {
      type: "resetGlobalTransition",
    });
    expect(global.present.transition).toEqual(transition);
    expect(selected.present.cues[0].transitionOverride?.effect).toBe("glitch");
    expect(resetCue.present.cues[0].transitionOverride).toBeUndefined();
    expect(resetGlobal.present.transition).toEqual(DEFAULT_CAPTION_TRANSITION);
    expect(captionEditorReducer(global, { type: "undo" }).present.transition)
      .toEqual(initial.present.transition);
    expect(captionEditorReducer(selected, { type: "undo" }).present)
      .toEqual(global.present);
  });

  it("coalesces one transition slider interaction into one undo step", () => {
    const initial = state();
    const first = captionEditorReducer(initial, {
      type: "setGlobalTransition",
      transition: { effect: "fade", entranceDurationMs: 500, speed: 1 },
      interactionId: "speed-drag",
    });
    const second = captionEditorReducer(first, {
      type: "setGlobalTransition",
      transition: { effect: "fade", entranceDurationMs: 500, speed: 1.5 },
      interactionId: "speed-drag",
    });
    expect(second.past).toHaveLength(1);
    expect(captionEditorReducer(second, { type: "undo" }).present.transition)
      .toEqual(initial.present.transition);
  });

  it("rejects an invalid transition without changing the document", () => {
    const initial = state();
    const result = captionEditorReducer(initial, {
      type: "setGlobalTransition",
      transition: { effect: "fade", entranceDurationMs: 600, speed: 3 },
    });
    expect(result.present).toBe(initial.present);
    expect(result.notice?.code).toBe("TRANSITION_SETTING_INVALID");
  });

  it.each([
    [{ key: "z", ctrlKey: true, metaKey: false, shiftKey: false }, "undo"],
    [{ key: "z", ctrlKey: false, metaKey: true, shiftKey: true }, "redo"],
    [{ key: "y", ctrlKey: true, metaKey: false, shiftKey: false }, "redo"],
  ] as const)("maps history keyboard shortcuts", (input, expected) => {
    expect(getHistoryShortcut(input)).toBe(expected);
  });

  it("leaves native text-field undo alone", () => {
    expect(getHistoryShortcut({
      key: "z",
      ctrlKey: true,
      metaKey: false,
      shiftKey: false,
      targetTagName: "INPUT",
    })).toBeNull();
    expect(getHistoryShortcut({
      key: "z",
      ctrlKey: true,
      metaKey: false,
      shiftKey: false,
      targetIsContentEditable: true,
    })).toBeNull();
  });

  it("moves and nudges a cue as one undo step each", () => {
    const initial = reduce(state(), { type: "setVideoDuration", durationMs: 3_000 });
    const moved = captionEditorReducer(initial, {
      type: "moveCue",
      cueId: "cue-1",
      deltaMs: 500,
    });
    const nudged = captionEditorReducer(moved, {
      type: "nudgeCue",
      cueId: "cue-1",
      deltaMs: 30,
    });

    expect(moved.present.cues[0]).toMatchObject({ startMs: 500, endMs: 1_500 });
    expect(nudged.present.cues[0]).toMatchObject({ startMs: 530, endMs: 1_530 });
    expect(nudged.past).toHaveLength(2);
    expect(captionEditorReducer(nudged, { type: "undo" }).present).toEqual(moved.present);
  });

  it("resizes either edge and recalculates approximate words", () => {
    const initial = reduce(state(), { type: "setVideoDuration", durationMs: 3_000 });
    const start = captionEditorReducer(initial, {
      type: "resizeCue",
      cueId: "cue-1",
      edge: "start",
      timeMs: 200,
    });
    const end = captionEditorReducer(start, {
      type: "resizeCue",
      cueId: "cue-1",
      edge: "end",
      timeMs: 1_500,
    });

    expect(end.present.cues[0]).toMatchObject({ startMs: 200, endMs: 1_500 });
    expect(end.present.cues[0].words.at(-1)?.endMs).toBe(1_500);
  });

  it.each([
    [{ type: "moveCue", cueId: "cue-1", deltaMs: -1 }],
    [{ type: "resizeCue", cueId: "cue-1", edge: "end", timeMs: 299 }],
    [{ type: "nudgeCue", cueId: "cue-1", deltaMs: 2_100 }],
  ] as const)("rejects an invariant-breaking timing command", (command) => {
    const initial = reduce(state(), { type: "setVideoDuration", durationMs: 2_000 });
    const rejected = captionEditorReducer(initial, command);

    expect(rejected.present).toBe(initial.present);
    expect(rejected.notice).not.toBeNull();
  });

  it("rejects cue movement into a neighbor", () => {
    const initial = reduce(state([
      cue("cue-1", 0, 1_000),
      cue("cue-2", 1_100, 2_000),
    ]), { type: "setVideoDuration", durationMs: 3_000 });
    const rejected = captionEditorReducer(initial, {
      type: "moveCue",
      cueId: "cue-1",
      deltaMs: 200,
    });

    expect(rejected.present).toBe(initial.present);
    expect(rejected.notice?.code).toBe("CUE_OVERLAP");
  });

  it("splits at the playhead, assigns words by side, and undoes once", () => {
    const source = cue("cue-1", 0, 1_200, "one two three four");
    const initial = reduce(state([source]), {
      type: "setVideoDuration",
      durationMs: 2_000,
    });
    const split = captionEditorReducer(initial, {
      type: "splitCue",
      cueId: "cue-1",
      playheadMs: 600,
      newCueId: "cue-2",
      newWordIdPrefix: "split-word",
    });

    expect(split.present.cues.map((item) => item.text)).toEqual([
      "one two",
      "three four",
    ]);
    expect(split.present.selectedCueId).toBe("cue-2");
    expect(split.past).toHaveLength(1);
    expect(captionEditorReducer(split, { type: "undo" }).present).toEqual(initial.present);
  });

  it("puts a straddling word on its nearer side when splitting", () => {
    const source = cue("cue-1", 0, 1_200, "one two three");
    source.words = [
      { id: "one", text: "one", startMs: 0, endMs: 300, timingSource: "provider" },
      { id: "two", text: "two", startMs: 300, endMs: 850, timingSource: "provider" },
      { id: "three", text: "three", startMs: 850, endMs: 1_200, timingSource: "provider" },
    ];
    const initial = reduce(state([source]), { type: "setVideoDuration", durationMs: 2_000 });
    const split = captionEditorReducer(initial, {
      type: "splitCue",
      cueId: "cue-1",
      playheadMs: 700,
      newCueId: "cue-2",
      newWordIdPrefix: "word",
    });

    expect(split.present.cues.map((item) => item.text)).toEqual(["one two", "three"]);
  });

  it("rejects a split inside the minimum-duration boundary", () => {
    const initial = reduce(state(), { type: "setVideoDuration", durationMs: 2_000 });
    const rejected = captionEditorReducer(initial, {
      type: "splitCue",
      cueId: "cue-1",
      playheadMs: 200,
      newCueId: "cue-2",
      newWordIdPrefix: "word",
    });

    expect(rejected.present).toBe(initial.present);
    expect(rejected.notice?.code).toBe("SPLIT_NOT_AVAILABLE");
  });

  it("merges with the next cue and recalculates timing", () => {
    const initial = state([
      cue("cue-1", 0, 1_000, "first cue"),
      cue("cue-2", 1_100, 2_000, "second cue"),
    ]);
    const merged = captionEditorReducer(initial, {
      type: "mergeWithNext",
      cueId: "cue-1",
    });

    expect(merged.present.cues).toHaveLength(1);
    expect(merged.present.cues[0]).toMatchObject({
      id: "cue-1",
      startMs: 0,
      endMs: 2_000,
      text: "first cue second cue",
    });
  });

  it("rejects merging the final cue", () => {
    const initial = state();
    const rejected = captionEditorReducer(initial, {
      type: "mergeWithNext",
      cueId: "cue-1",
    });
    expect(rejected.present).toBe(initial.present);
    expect(rejected.notice?.code).toBe("CUE_NOT_FOUND");
  });

  it("duplicates into the nearest fitting gap with new stable IDs", () => {
    const initial = reduce(state(), { type: "setVideoDuration", durationMs: 3_000 });
    const duplicated = captionEditorReducer(initial, {
      type: "duplicateCue",
      cueId: "cue-1",
      newCueId: "copy",
      newWordIdPrefix: "copy-word",
    });

    expect(duplicated.present.cues[1]).toMatchObject({
      id: "copy",
      startMs: 1_000,
      endMs: 2_000,
    });
    expect(duplicated.present.cues[1].words.every((word) =>
      word.id.startsWith("copy-word-")
    )).toBe(true);
  });

  it("rejects duplication when no fitting gap exists", () => {
    const initial = reduce(state(), { type: "setVideoDuration", durationMs: 1_000 });
    const rejected = captionEditorReducer(initial, {
      type: "duplicateCue",
      cueId: "cue-1",
      newCueId: "copy",
      newWordIdPrefix: "copy-word",
    });
    expect(rejected.present).toBe(initial.present);
    expect(rejected.notice?.code).toBe("NO_AVAILABLE_GAP");
  });

  it("regroups captions as one validated undo step and restores exact IDs", () => {
    const source = cue("sentence", 0, 1_800, "one two three four five six");
    const initial = reduce(state([source]), {
      type: "setVideoDuration",
      durationMs: 2_000,
    });
    const regrouped = captionEditorReducer(initial, {
      type: "regroupCues",
      mode: 2,
    });

    expect(regrouped.present.cues.map((item) => item.text)).toEqual([
      "one two",
      "three four",
      "five six",
    ]);
    expect(regrouped.past).toHaveLength(1);
    const undone = captionEditorReducer(regrouped, { type: "undo" });
    expect(undone.present.cues).toEqual(initial.present.cues);
    expect(undone.present.cues[0].id).toBe("sentence");
  });

  it("keeps selection on the regrouped cue containing the prior first word", () => {
    const first = cue("first", 0, 900, "one two three");
    const second = cue("second", 900, 1_800, "four five six");
    const initial = reduce(
      state([first, second]),
      { type: "setVideoDuration", durationMs: 2_000 },
      { type: "selectCue", cueId: "second" },
    );
    const regrouped = captionEditorReducer(initial, {
      type: "regroupCues",
      mode: 2,
    });
    const selected = regrouped.present.cues.find(
      (item) => item.id === regrouped.present.selectedCueId,
    );
    expect(selected?.words.some((word) => word.id === second.words[0].id)).toBe(true);
  });

  it("notices an unchanged regroup without adding history", () => {
    const initial = reduce(state([cue("source", 0, 1_200, "one two three four")]), {
      type: "setVideoDuration",
      durationMs: 1_200,
    });
    const first = captionEditorReducer(initial, { type: "regroupCues", mode: 2 });
    const repeated = captionEditorReducer(first, { type: "regroupCues", mode: 2 });
    expect(repeated.present).toBe(first.present);
    expect(repeated.past).toEqual(first.past);
    expect(repeated.notice?.code).toBe("REGROUP_UNCHANGED");
  });

  it("regroups an editor-produced mixed document in every mode and undoes exactly", () => {
    const sinhala = cue("sinhala", 0, 1_800, "සිංහල වචන සමඟ උපසිරිසි");
    const editable = cue("editable", 1_800, 3_600, "before text split merge");
    let produced = reduce(
      state([sinhala, editable]),
      { type: "setVideoDuration", durationMs: 3_600 },
      { type: "updateCueText", cueId: "editable", text: "edited text split merge", at: 1 },
      { type: "setCueWordTiming", cueId: "sinhala", wordTiming: { offsetMs: 75, speed: 0.9 } },
      {
        type: "splitCue",
        cueId: "editable",
        playheadMs: 2_700,
        newCueId: "editable-right",
        newWordIdPrefix: "editable-right-word",
      },
      { type: "mergeWithNext", cueId: "editable" },
    );
    produced = captionEditorReducer(produced, { type: "regroupCues", mode: "auto" });
    const initial = {
      ...createCaptionEditorState({ ...produced.present, wordGrouping: null }),
      videoDurationMs: 3_600,
    };
    const initialDocument = structuredClone(initial.present);

    const outcomes = (["auto", 2, 3, 4, 5] as const).map((mode) => {
      const next = captionEditorReducer(initial, { type: "regroupCues", mode });
      const changed = next.present !== initial.present;
      return {
        mode,
        ok: changed,
        changed,
        error: next.notice?.code ?? null,
        noticeText: next.notice?.message ?? null,
        grouping: next.present.wordGrouping,
        undoExactCues: changed
          ? JSON.stringify(captionEditorReducer(next, { type: "undo" }).present.cues) ===
            JSON.stringify(initialDocument.cues)
          : false,
      };
    });

    expect(outcomes).toEqual((["auto", 2, 3, 4, 5] as const).map((mode) => ({
      mode,
      ok: true,
      changed: true,
      error: null,
      noticeText: null,
      grouping: mode,
      undoExactCues: true,
    })));
  });

  it("surfaces a short-group merge notice and keeps one undo step", () => {
    const source = cue("short", 0, 400, "one two three four");
    const initial = {
      ...state([source]),
      videoDurationMs: 1_000,
    };
    const regrouped = captionEditorReducer(initial, { type: "regroupCues", mode: 2 });
    expect(regrouped.notice?.code).toBe("REGROUP_MERGED_SHORT_GROUP");
    expect(regrouped.notice?.message).toContain("one two");
    expect(regrouped.present.cues).toHaveLength(1);
    expect(captionEditorReducer(regrouped, { type: "undo" }).present.cues)
      .toEqual(initial.present.cues);
  });

  it("summarizes many real regroupCues merge notices and keeps the first example", () => {
    const words = Array.from({ length: 60 }, (_, index) => `w${index + 1}`).join(" ");
    const source = cue("fast", 0, 3_600, words);
    const regrouped = regroupCues(
      createProjectDocument({ cues: [source] }),
      3,
      { videoDurationMs: 3_600 },
    );
    expect(regrouped.ok).toBe(true);
    if (!regrouped.ok) return;
    const merges = regrouped.notices.filter(
      (item) => item.code === "REGROUP_MERGED_SHORT_GROUP",
    );
    expect(merges.length).toBeGreaterThan(1);
    const example = merges[0].message.match(/“([^”]+)”/)?.[1];
    const notice = regroupNotice(regrouped.notices);
    expect(notice).toEqual({
      code: "REGROUP_MERGED_SHORT_GROUP",
      message: `Merged ${merges.length} short groups because there was no silence to reach 300 ms (first: “${example}”).`,
    });
  });

  it("keeps a single merge notice unchanged and appends trim separately", () => {
    const source = cue("short", 0, 400, "one two three four");
    const single = regroupCues(
      createProjectDocument({ cues: [source] }),
      2,
      { videoDurationMs: 1_000 },
    );
    expect(single.ok).toBe(true);
    if (!single.ok) return;
    expect(regroupNotice(single.notices)).toEqual({
      code: "REGROUP_MERGED_SHORT_GROUP",
      message: single.notices[0].message,
    });

    const trim = {
      code: "REGROUP_TRIMMED_OVERLAPS" as const,
      message: "Trimmed 2 overlapping word boundaries (largest 50 ms) so captions do not overlap.",
    };
    expect(regroupNotice([single.notices[0], trim])).toEqual({
      code: "REGROUP_MERGED_SHORT_GROUP",
      message: `${single.notices[0].message} ${trim.message}`,
    });
  });

  it("falls back to no example when merge wording cannot be parsed", () => {
    const notice = regroupNotice([
      { code: "REGROUP_MERGED_SHORT_GROUP", message: "first merge" },
      { code: "REGROUP_MERGED_SHORT_GROUP", message: "second merge" },
    ]);
    expect(notice).toEqual({
      code: "REGROUP_MERGED_SHORT_GROUP",
      message: "Merged 2 short groups because there was no silence to reach 300 ms.",
    });
  });

  it("keeps the partial style failure message byte-for-byte when regroup is unsafe", () => {
    const broken = cue("broken", 0, 1_000, "one two");
    broken.words[1] = { ...broken.words[1], text: "different" };
    const initial = {
      ...state([broken]),
      videoDurationMs: 2_000,
    };
    const configuration = configurationFromTemplate(getBuiltinCaptionTemplate("gold-block"));
    const applied = captionEditorReducer(initial, {
      type: "applyStyleConfiguration",
      configuration,
      requestId: "partial-template",
      source: "template",
    });
    expect(applied.present.cues).toEqual(initial.present.cues);
    expect(applied.present.globalStyle).toEqual(configuration.style);
    expect(applied.notice).toEqual({
      code: "WORD_TEXT_MISMATCH",
      message: "Template applied. Word grouping was not applied because the caption text is out of sync.",
    });
    expect(applied.styleConfigurationOutcome).toEqual({
      requestId: "partial-template",
      committed: true,
      notice: applied.notice,
    });
  });

  it("surfaces a merge notice from the style-template regroup success path", () => {
    const source = cue("style-short", 0, 400, "one two three four");
    const initial = {
      ...state([source]),
      videoDurationMs: 1_000,
    };
    const configuration = {
      ...configurationFromTemplate(getBuiltinCaptionTemplate("gold-block")),
      grouping: 2 as const,
    };
    const applied = captionEditorReducer(initial, {
      type: "applyStyleConfiguration",
      configuration,
      requestId: "merge-template",
      source: "template",
    });
    expect(applied.present.wordGrouping).toBe(2);
    expect(applied.present.cues).toHaveLength(1);
    expect(applied.notice?.code).toBe("REGROUP_MERGED_SHORT_GROUP");
    expect(applied.styleConfigurationOutcome).toEqual({
      requestId: "merge-template",
      committed: true,
      notice: applied.notice,
    });
  });

  it("rejects regrouping empty or inconsistent captions without changing the document", () => {    const empty = state([]);
    const emptyResult = captionEditorReducer(empty, { type: "regroupCues", mode: "auto" });
    expect(emptyResult.present).toBe(empty.present);
    expect(emptyResult.notice?.code).toBe("NO_CAPTIONS");

    const inconsistent = cue("broken", 0, 1_000, "one two");
    inconsistent.words[1] = { ...inconsistent.words[1], text: "different" };
    const brokenState = state([inconsistent]);
    const brokenResult = captionEditorReducer(brokenState, { type: "regroupCues", mode: 2 });
    expect(brokenResult.present).toBe(brokenState.present);
    expect(brokenResult.notice?.code).toBe("WORD_TEXT_MISMATCH");
  });

  it("includes the validation code when a regroup proposal fails commit validation", () => {
    const invalidPosition = createProjectDocument({
      cues: [cue("source", 0, 1_200, "one two three four")],
      position: { ...createProjectDocument().position, x: 2 },
    });
    const initial = {
      ...createCaptionEditorState(invalidPosition),
      videoDurationMs: 1_200,
    };
    const rejected = captionEditorReducer(initial, { type: "regroupCues", mode: 2 });

    expect(rejected.present).toBe(initial.present);
    expect(rejected.notice).toEqual({
      code: "POSITION_OUT_OF_RANGE",
      message: "Word grouping could not create valid caption timing (POSITION_OUT_OF_RANGE).",
    });
  });

  it("applies global and selected-cue style properties as undoable commands", () => {
    const initial = state();
    const global = captionEditorReducer(initial, {
      type: "setGlobalStyleProperty",
      property: "fontWeight",
      value: 400,
    });
    const selected = captionEditorReducer(global, {
      type: "setCueStyleProperty",
      cueId: "cue-1",
      property: "fillColor",
      value: "#abcdef",
    });
    expect(global.present.globalStyle.fontWeight).toBe(400);
    expect(selected.present.cues[0].styleOverride?.fillColor).toBe("#abcdef");
    expect(selected.past).toHaveLength(2);
    expect(captionEditorReducer(selected, { type: "undo" }).present).toEqual(global.present);
  });

  it("changes global and per-cue Sinhala rendering as undoable style edits", () => {
    const initial = state();
    const global = captionEditorReducer(initial, {
      type: "setGlobalStyleProperty",
      property: "sinhalaRendering",
      value: "fm-abhaya",
    });
    const selected = captionEditorReducer(global, {
      type: "setCueStyleProperty",
      cueId: "cue-1",
      property: "sinhalaRendering",
      value: "unicode",
    });

    expect(selected.present.globalStyle.sinhalaRendering).toBe("fm-abhaya");
    expect(selected.present.cues[0].styleOverride?.sinhalaRendering).toBe("unicode");
    expect(captionEditorReducer(selected, { type: "undo" }).present).toEqual(global.present);
    expect(captionEditorReducer(global, { type: "undo" }).present.globalStyle.sinhalaRendering)
      .toBe("unicode");
  });

  it("resets one override or the whole cue to global style", () => {
    const styled = reduce(
      state(),
      { type: "setCueStyleProperty", cueId: "cue-1", property: "fillColor", value: "#abcdef" },
      { type: "setCueStyleProperty", cueId: "cue-1", property: "fontWeight", value: 400 },
    );
    const oneReset = captionEditorReducer(styled, {
      type: "resetCueStyleProperty",
      cueId: "cue-1",
      property: "fillColor",
    });
    expect(oneReset.present.cues[0].styleOverride).toEqual({ fontWeight: 400 });
    const allReset = captionEditorReducer(oneReset, { type: "resetCueStyle", cueId: "cue-1" });
    expect(allReset.present.cues[0].styleOverride).toBeUndefined();
    expect(captionEditorReducer(allReset, { type: "undo" }).present).toEqual(oneReset.present);
  });

  it("coalesces one slider interaction into one undo step", () => {
    const changed = reduce(
      state(),
      {
        type: "setGlobalStyleProperty",
        property: "fontSize",
        value: 0.06,
        interactionId: "drag-1",
      },
      {
        type: "setGlobalStyleProperty",
        property: "fontSize",
        value: 0.07,
        interactionId: "drag-1",
      },
    );
    expect(changed.past).toHaveLength(1);
    expect(changed.present.globalStyle.fontSize).toBe(0.07);
    expect(captionEditorReducer(changed, { type: "undo" }).present.globalStyle.fontSize)
      .toBe(state().present.globalStyle.fontSize);
  });

  it("coalesces nested style-engine slider patches into one undo step", () => {
    const initial = state();
    const changed = reduce(
      initial,
      {
        type: "setGlobalStylePatch",
        patch: { glow: { color: "#ffffff", blurEm: 0.2, strength: 0.3 } },
        property: "glow",
        interactionId: "glow-drag",
      },
      {
        type: "setGlobalStylePatch",
        patch: { glow: { color: "#ffffff", blurEm: 0.5, strength: 0.8 } },
        property: "glow",
        interactionId: "glow-drag",
      },
    );

    expect(changed.past).toHaveLength(1);
    expect(changed.present.globalStyle.glow).toMatchObject({ blurEm: 0.5, strength: 0.8 });
    expect(captionEditorReducer(changed, { type: "undo" }).present).toEqual(initial.present);
  });

  it("applies and undoes a per-cue gradient override without changing other cues", () => {
    const initial = state([
      cue("cue-1", 0, 1_000, "First"),
      cue("cue-2", 1_000, 2_000, "Second"),
    ]);
    const changed = captionEditorReducer(initial, {
      type: "setCueStylePatch",
      cueId: "cue-1",
      patch: {
        textFill: { mode: "linear-gradient", stops: ["#111111", "#eeeeee"], angleDeg: 45 },
        firstWordAccentColor: "#abcdef",
      },
    });

    expect(changed.past).toEqual([initial.present]);
    expect(changed.present.cues[0].styleOverride).toMatchObject({
      firstWordAccentColor: "#abcdef",
      textFill: { mode: "linear-gradient", angleDeg: 45 },
    });
    expect(changed.present.cues[1]).toEqual(initial.present.cues[1]);
    expect(captionEditorReducer(changed, { type: "undo" }).present).toEqual(initial.present);
  });

  it("recolors the project as one undoable step while respecting per-cue overrides", () => {
    const initialDocument = createProjectDocument({
      cues: [{ ...cue("cue-1", 0, 1_000, "First"), styleOverride: { fillColor: "#999999" } }],
    });
    const initial = createCaptionEditorState(initialDocument);
    const style = {
      ...initialDocument.globalStyle,
      fillColor: "#123456",
      textFill: { mode: "linear-gradient" as const, stops: ["#123456", "#abcdef"] as const, angleDeg: 90 },
    };
    const highlight = {
      ...DEFAULT_HIGHLIGHT_SETTINGS,
      activeWordTextColor: "#fedcba",
    };
    const changed = captionEditorReducer(initial, {
      type: "applyTemplateColors",
      style,
      highlight,
    });

    expect(changed.past).toEqual([initial.present]);
    expect(changed.present.globalStyle).toEqual(style);
    expect(changed.present.highlight).toEqual(highlight);
    expect(changed.present.cues[0].styleOverride).toEqual({ fillColor: "#999999" });
    expect(captionEditorReducer(changed, { type: "undo" }).present).toEqual(initial.present);
  });

  it("sets precise timing, captures the first original timing once, and restores it through undo and redo", () => {
    const initial = captionEditorReducer(state(), { type: "setVideoDuration", durationMs: 5_000 });
    const first = captionEditorReducer(initial, {
      type: "setCueTiming", cueId: "cue-1", startMs: 500, endMs: 1_500,
    });
    expect(first.present.cues[0]).toMatchObject({
      startMs: 500,
      endMs: 1_500,
      originalTiming: { startMs: 0, endMs: 1_000 },
    });
    const second = captionEditorReducer(first, {
      type: "setCueTiming", cueId: "cue-1", startMs: 600, endMs: 1_600,
    });
    expect(second.present.cues[0].originalTiming).toEqual({ startMs: 0, endMs: 1_000 });
    expect(captionEditorReducer(second, { type: "undo" }).present).toEqual(first.present);
    expect(captionEditorReducer(captionEditorReducer(second, { type: "undo" }), { type: "redo" }).present)
      .toEqual(second.present);

    const reset = captionEditorReducer(second, { type: "resetCueTiming", cueId: "cue-1" });
    expect(reset.present.cues[0]).toMatchObject({
      startMs: 0,
      endMs: 1_000,
      originalTiming: { startMs: 0, endMs: 1_000 },
    });
    expect(reset.past).toHaveLength(3);
  });

  it.each([
    ["end before start", -1, 400, 300, "END_NOT_AFTER_START"],
    ["below minimum", -1, 400, 699, "CUE_TOO_SHORT"],
    ["overlap", 1, 700, 1_300, "CUE_OVERLAP"],
    ["past video", -1, 4_800, 5_100, "END_PAST_DURATION"],
    ["negative", -1, -1, 500, "START_NEGATIVE"],
    ["non-finite", -1, Number.NaN, 500, "TIME_NOT_FINITE"],
  ])("rejects precise timing when %s", (_label, cueIndex, startMs, endMs, code) => {
    const cues = cueIndex === 1
      ? [cue("cue-1", 0, 800), cue("cue-2", 1_000, 1_500)]
      : [cue("cue-1", 0, 800)];
    const initial = captionEditorReducer(state(cues), { type: "setVideoDuration", durationMs: 5_000 });
    const result = captionEditorReducer(initial, {
      type: "setCueTiming",
      cueId: cueIndex === 1 ? "cue-2" : "cue-1",
      startMs,
      endMs,
    });
    expect(result.present).toBe(initial.present);
    expect(result.notice?.code).toBe(code);
  });

  it("captures original timing for nudge and drag commands without changing their history behavior", () => {
    const initial = captionEditorReducer(state(), { type: "setVideoDuration", durationMs: 5_000 });
    const nudged = captionEditorReducer(initial, { type: "nudgeCue", cueId: "cue-1", deltaMs: 30 });
    const dragged = captionEditorReducer(nudged, { type: "moveCue", cueId: "cue-1", deltaMs: 100 });
    expect(nudged.past).toHaveLength(1);
    expect(dragged.past).toHaveLength(2);
    expect(dragged.present.cues[0].originalTiming).toEqual({ startMs: 0, endMs: 1_000 });
  });

  it("clears original timing when split, merge, duplicate, or regroup changes cue meaning", () => {
    const original = recalculateApproximateWords({
      ...cue("cue-1", 0, 1_200, "one two three four"),
      originalTiming: { startMs: 0, endMs: 1_000 },
    });
    const initial = captionEditorReducer(state([original]), { type: "setVideoDuration", durationMs: 5_000 });
    const split = captionEditorReducer(initial, {
      type: "splitCue", cueId: "cue-1", playheadMs: 600,
      newCueId: "cue-2", newWordIdPrefix: "split-word",
    });
    expect(split.present.cues.every((item) => item.originalTiming === undefined)).toBe(true);

    const merged = captionEditorReducer(split, { type: "mergeWithNext", cueId: "cue-1" });
    expect(merged.present.cues[0].originalTiming).toBeUndefined();
    const duplicated = captionEditorReducer(merged, {
      type: "duplicateCue", cueId: "cue-1", newCueId: "copy", newWordIdPrefix: "copy-word",
    });
    expect(duplicated.present.cues.find((item) => item.id === "copy")?.originalTiming).toBeUndefined();
    const regrouped = captionEditorReducer(initial, { type: "regroupCues", mode: 2 });
    expect(regrouped.present.cues.every((item) => item.originalTiming === undefined)).toBe(true);
  });

  it("auto-splits one long cue as one undoable edit while preserving text and overrides", () => {
    const text = "a ".repeat(51).trim();
    const source = recalculateApproximateWords({
      ...cue("cue-1", 0, 12_000, text),
      styleOverride: { fontWeight: 700 },
      transitionOverride: DEFAULT_CAPTION_TRANSITION,
      originalTiming: { startMs: 0, endMs: 10_000 },
    });
    const initial = captionEditorReducer(state([source]), { type: "setVideoDuration", durationMs: 12_000 });
    const result = captionEditorReducer(initial, {
      type: "autoSplitLongCue",
      cueId: source.id,
      newCueIds: ["cue-2"],
      newWordIdPrefixes: ["left", "right"],
    });
    expect(result.notice).toBeNull();
    expect(result.past).toEqual([initial.present]);
    expect(result.present.cues.map((item) => item.text).join("")).toBe(text);
    expect(result.present.cues.every((item) => item.styleOverride?.fontWeight === 700)).toBe(true);
    expect(result.present.cues.every((item) => item.originalTiming === undefined)).toBe(true);
    expect(captionEditorReducer(result, { type: "undo" }).present).toEqual(initial.present);
  });

  it("shifts a range as one undoable step, captures original timing once, and redoes exactly", () => {
    const initial = captionEditorReducer(state([
      cue("a", 0, 800), cue("b", 1_000, 1_800), cue("c", 2_000, 2_800),
    ]), { type: "setVideoDuration", durationMs: 4_000 });
    const shifted = captionEditorReducer(initial, {
      type: "shiftCues", cueIds: ["b", "c"], deltaMs: 100,
    });
    expect(shifted.past).toEqual([initial.present]);
    expect(shifted.present.cues.slice(1).map((item) => item.originalTiming)).toEqual([
      { startMs: 1_000, endMs: 1_800 },
      { startMs: 2_000, endMs: 2_800 },
    ]);
    const shiftedAgain = captionEditorReducer(shifted, {
      type: "shiftCues", cueIds: ["b", "c"], deltaMs: 50,
    });
    expect(shiftedAgain.present.cues[1].originalTiming).toEqual({ startMs: 1_000, endMs: 1_800 });
    const undone = captionEditorReducer(shiftedAgain, { type: "undo" });
    expect(undone.present).toEqual(shifted.present);
    expect(captionEditorReducer(undone, { type: "redo" }).present).toEqual(shiftedAgain.present);
  });

  it("stretches a range as one step and rejects invalid plans without history", () => {
    const initial = captionEditorReducer(state([
      cue("a", 0, 800), cue("b", 1_000, 1_800), cue("c", 2_000, 3_000), cue("d", 3_500, 4_200),
    ]), { type: "setVideoDuration", durationMs: 5_000 });
    const stretched = captionEditorReducer(initial, {
      type: "stretchCues", firstCueId: "b", lastCueId: "c", newStartMs: 900, newEndMs: 3_400,
    });
    expect(stretched.past).toEqual([initial.present]);
    expect(stretched.present.cues[1].startMs).toBe(900);
    expect(stretched.present.cues[2].endMs).toBe(3_400);

    const rejected = captionEditorReducer(initial, {
      type: "stretchCues", firstCueId: "b", lastCueId: "c", newStartMs: 700, newEndMs: 3_000,
    });
    expect(rejected.present).toBe(initial.present);
    expect(rejected.past).toEqual(initial.past);
    expect(rejected.notice?.code).toBe("OUTSIDE_OVERLAP");
  });

  it("resets every eligible cue in a range once and reports skipped cues", () => {
    const initial = captionEditorReducer(state([
      { ...cue("a", 100, 900), originalTiming: { startMs: 0, endMs: 800 } },
      cue("b", 1_000, 1_800),
      { ...cue("c", 2_100, 2_900), originalTiming: { startMs: 2_000, endMs: 2_800 } },
    ]), { type: "setVideoDuration", durationMs: 4_000 });
    const reset = captionEditorReducer(initial, {
      type: "resetCuesTiming", cueIds: ["a", "b", "c"],
    });
    expect(reset.past).toEqual([initial.present]);
    expect(reset.present.cues.map((item) => [item.startMs, item.endMs])).toEqual([
      [0, 800], [1_000, 1_800], [2_000, 2_800],
    ]);
    expect(reset.notice?.message).toBe("2 captions restored; 1 skipped without changed original timing.");
    expect(captionEditorReducer(reset, { type: "undo" }).present).toEqual(initial.present);
  });
});
