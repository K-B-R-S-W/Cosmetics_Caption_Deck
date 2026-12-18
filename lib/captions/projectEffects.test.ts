import { describe, expect, it } from "vitest";
import { captionEditorReducer, createCaptionEditorState, createProjectDocument } from "@/lib/captions";
import { decodeDocument, persistedProjection } from "@/lib/projects/projectDocument";
import { gradeFromLook } from "./grade";

const start = () => createCaptionEditorState(createProjectDocument({
  cues: [{ id: "a", startMs: 0, endMs: 2000, text: "Hi", words: [{ id: "w", text: "Hi", startMs: 0, endMs: 2000, timingSource: "approximate" }] }],
}));

describe("project effects (grade, loop, exit)", () => {
  it("starts with none of them, so old projects are untouched", () => {
    const doc = start().present;
    expect(doc.grade).toBeUndefined();
    expect(doc.loopAnimation).toBeUndefined();
    expect(doc.exitAnimation).toBeUndefined();
  });
  it("sets, undoes, and clears back to the default (the key is removed)", () => {
    const set = captionEditorReducer(start(), { type: "setProjectEffect", key: "grade", value: gradeFromLook("cinematic") });
    expect(set.present.grade).toMatchObject({ look: "cinematic" });
    expect(captionEditorReducer(set, { type: "undo" }).present.grade).toBeUndefined();
    const cleared = captionEditorReducer(set, { type: "setProjectEffect", key: "grade", value: null });
    expect("grade" in cleared.present).toBe(false);
    const neutral = captionEditorReducer(set, { type: "setProjectEffect", key: "grade", value: gradeFromLook("natural") });
    expect("grade" in neutral.present).toBe(false);
  });
  it("repairs bad values rather than storing them", () => {
    const next = captionEditorReducer(start(), { type: "setProjectEffect", key: "loopAnimation", value: { effect: "sway", speed: 99, intensity: -1 } });
    expect(next.present.loopAnimation).toEqual({ effect: "sway", speed: 2, intensity: 0.25 });
  });
  it("one slider drag is one undo step", () => {
    let state = start();
    for (const exposure of [0.1, 0.2, 0.3]) {
      state = captionEditorReducer(state, { type: "setProjectEffect", key: "grade", value: { ...gradeFromLook("natural"), exposure }, interactionId: "drag1" });
    }
    expect(state.present.grade).toMatchObject({ exposure: 0.3 });
    expect(state.past).toHaveLength(1);
  });
  it("setting the same thing again adds no undo step", () => {
    const once = captionEditorReducer(start(), { type: "setProjectEffect", key: "exitAnimation", value: { effect: "fade", durationMs: 400 } });
    const twice = captionEditorReducer(once, { type: "setProjectEffect", key: "exitAnimation", value: { effect: "fade", durationMs: 400 } });
    expect(twice.past).toHaveLength(1);
  });
  it("saves in a v18 document and loads back", () => {
    const state = captionEditorReducer(captionEditorReducer(start(), { type: "setProjectEffect", key: "grade", value: gradeFromLook("warm") }),
      { type: "setProjectEffect", key: "loopAnimation", value: { effect: "float", speed: 1, intensity: 0.5 } });
    const stored = JSON.parse(JSON.stringify(persistedProjection(state.present)));
    expect(stored.version).toBe(18);
    const loaded = decodeDocument(stored, 18);
    expect(loaded.grade).toMatchObject({ look: "warm" });
    expect(loaded.loopAnimation).toMatchObject({ effect: "float" });
  });
  it("stays a v17 document when none is set", () => {
    expect(persistedProjection(start().present).version).toBe(17);
  });
});
