import { describe, expect, it } from "vitest";
import { captionEditorReducer, createCaptionEditorState, createPasteCuesCommand, createProjectDocument } from "@/lib/captions";
import { copiedCaptions, copyCaptions, clearCopiedCaptions } from "./clipboard";
import type { CaptionCue } from "./document";

const word = (id: string, text: string, startMs: number, endMs: number, manual = false) =>
  ({ id, text, startMs, endMs, timingSource: manual ? ("manual" as const) : ("approximate" as const) });
const cue = (id: string, startMs: number, endMs: number, text: string, manual = false): CaptionCue => ({
  id, startMs, endMs, text, words: [word(`${id}-w`, text, startMs, endMs, manual)],
});
function stateWith(cues: CaptionCue[], durationMs = 20_000) {
  return { ...createCaptionEditorState(createProjectDocument({ cues })), videoDurationMs: durationMs };
}

describe("paste captions", () => {
  it("places a copied caption at the playhead with new ids, keeping its length and style", () => {
    const source = { ...cue("a", 1000, 3000, "Hello"), styleOverride: { fontSize: 99 } };
    const next = captionEditorReducer(stateWith([source]), createPasteCuesCommand([source], 8000));
    expect(next.notice, JSON.stringify(next.notice)).toBeNull();
    expect(next.present.cues).toHaveLength(2);
    const pasted = next.present.cues[1];
    expect([pasted.startMs, pasted.endMs]).toEqual([8000, 10000]);
    expect(pasted.id).not.toBe("a");
    expect(pasted.text).toBe("Hello");
    expect(pasted.styleOverride).toEqual({ fontSize: 99 });
    expect(pasted.words.every((w) => w.id !== "a-w")).toBe(true);
    expect(next.present.selectedCueId).toBe(pasted.id);
  });

  it("keeps the gaps between several copied captions", () => {
    const block = [cue("a", 0, 1000, "One"), cue("b", 2500, 3500, "Two")];
    const next = captionEditorReducer(stateWith(block), createPasteCuesCommand(block, 10_000));
    const added = next.present.cues.slice(2);
    expect(added.map((c) => [c.startMs, c.endMs, c.text])).toEqual([[10_000, 11_000, "One"], [12_500, 13_500, "Two"]]);
  });

  it("moves to the nearest free stretch when the playhead is on another caption", () => {
    const existing = [cue("a", 0, 4000, "Busy"), cue("z", 9000, 12_000, "Later")];
    const next = captionEditorReducer(stateWith(existing), createPasteCuesCommand([cue("src", 0, 2000, "New")], 1000));
    const pasted = next.present.cues.find((c) => c.text === "New")!;
    expect(pasted.startMs).toBeGreaterThanOrEqual(4000);
    expect(pasted.endMs).toBeLessThanOrEqual(9000);
  });

  it("says there is no room instead of overlapping", () => {
    const existing = [cue("a", 0, 5000, "A"), cue("b", 5200, 20_000, "B")];
    const state = stateWith(existing);
    const next = captionEditorReducer(state, createPasteCuesCommand([cue("src", 0, 3000, "Big")], 1000));
    expect(next.present.cues).toHaveLength(2);
    expect(next.notice).toBeTruthy();
  });

  it("shifts manually timed words with the caption and is one undo step", () => {
    const manual = cue("m", 1000, 2000, "Hand", true);
    const next = captionEditorReducer(stateWith([manual]), createPasteCuesCommand([manual], 6000));
    expect(next.present.cues[1].words[0]).toMatchObject({ startMs: 6000, endMs: 7000, timingSource: "manual" });
    const undone = captionEditorReducer(next, { type: "undo" });
    expect(undone.present.cues).toHaveLength(1);
  });

  it("refuses an empty or oversized paste", () => {
    expect(captionEditorReducer(stateWith([]), createPasteCuesCommand([], 0)).present.cues).toHaveLength(0);
    const huge = Array.from({ length: 201 }, (_, i) => cue(`c${i}`, i * 10, i * 10 + 5, "x"));
    expect(captionEditorReducer(stateWith([], 100_000), createPasteCuesCommand(huge, 0)).present.cues).toHaveLength(0);
  });
});

describe("caption clipboard", () => {
  it("keeps a copy that later edits to the original cannot change, and returns plain text", () => {
    const source = cue("a", 0, 1000, "Keep me");
    const text = copyCaptions([source]);
    source.words[0].text = "changed";
    expect(text).toBe("Keep me");
    expect(copiedCaptions()[0].words[0].text).toBe("Keep me");
    clearCopiedCaptions();
    expect(copiedCaptions()).toEqual([]);
  });
});
