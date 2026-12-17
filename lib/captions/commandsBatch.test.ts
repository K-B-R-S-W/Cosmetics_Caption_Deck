import { describe, expect, it } from "vitest";
import {
  captionEditorReducer,
  createCaptionEditorState,
  createProjectDocument,
  fromTranscriptionResult,
  type CaptionCommand,
} from "@/lib/captions";

function start() {
  const cues = fromTranscriptionResult([
    { s: 0, e: 1, t: "one" },
    { s: 2, e: 3, t: "two" },
    { s: 4, e: 5, t: "three" },
  ]);
  return createCaptionEditorState(createProjectDocument({ cues }));
}
const size = (ids: readonly string[], value: number, interactionId?: string): CaptionCommand => ({
  type: "batch",
  commands: ids.map((cueId) => ({ type: "setCueStyleProperty", cueId, property: "fontSize", value, interactionId })),
});

describe("batch caption command", () => {
  it("edits only the listed captions as one undo step", () => {
    const state = start();
    const ids = state.present.cues.slice(0, 2).map((cue) => cue.id);
    const next = captionEditorReducer(state, size(ids, 0.08));
    expect(next.present.cues.map((cue) => cue.styleOverride?.fontSize)).toEqual([0.08, 0.08, undefined]);
    expect(next.past).toHaveLength(1);
    expect(captionEditorReducer(next, { type: "undo" }).present).toEqual(state.present);
  });

  it("keeps a whole slider drag in one undo step", () => {
    const state = start();
    const ids = state.present.cues.map((cue) => cue.id);
    let next = captionEditorReducer(state, size(ids, 0.06, "drag-1"));
    next = captionEditorReducer(next, size(ids, 0.07, "drag-1"));
    next = captionEditorReducer(next, size(ids, 0.08, "drag-1"));
    expect(next.past).toHaveLength(1);
    expect(captionEditorReducer(next, size(ids, 0.09, "drag-2")).past).toHaveLength(2);
  });

  it("changes nothing when one caption is missing", () => {
    const state = start();
    const next = captionEditorReducer(state, size([state.present.cues[0].id, "missing"], 0.08));
    expect(next.present).toBe(state.present);
    expect(next.past).toBe(state.past);
    expect(next.notice?.code).toBe("CUE_NOT_FOUND");
  });

  it("refuses commands that are not per-caption appearance edits", () => {
    const state = start();
    const next = captionEditorReducer(state, {
      type: "batch",
      commands: [{ type: "deleteCue", cueId: state.present.cues[0].id }],
    });
    expect(next).toBe(state);
  });
});
