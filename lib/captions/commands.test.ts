import { describe, expect, it } from "vitest";

import {
  CAPTION_HISTORY_LIMIT,
  captionEditorReducer,
  createCaptionEditorState,
  getHistoryShortcut,
  type CaptionCommand,
  type CaptionEditorState,
} from "./commands";
import {
  createProjectDocument,
  recalculateApproximateWords,
  type CaptionCue,
} from "./document";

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

describe("caption command history", () => {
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
      { type: "setPosition", position: { x: 0.4, y: 0.6 } },
      { type: "setSafeZone", safeZone: true },
    );

    expect(changed.past).toHaveLength(3);
    expect(changed.present.globalStyle.bold).toBe(false);
    expect(changed.present.position).toEqual({ x: 0.4, y: 0.6 });
    expect(changed.present.safeZone).toBe(true);
  });

  it("caps history at 200 snapshots", () => {
    let current = state();
    for (let index = 1; index <= CAPTION_HISTORY_LIMIT + 5; index += 1) {
      current = captionEditorReducer(current, {
        type: "setPosition",
        position: { x: 0.5, y: index / 1_000 },
      });
    }

    expect(current.past).toHaveLength(CAPTION_HISTORY_LIMIT);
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
});
