import { describe, expect, it } from "vitest";
import { captionEditorReducer, createCaptionEditorState, createProjectDocument, DEFAULT_GLOBAL_STYLE, validateDocument } from "@/lib/captions";
import { decodeDocument, persistedProjection } from "@/lib/projects/projectDocument";

const stateWith = () => createCaptionEditorState(createProjectDocument({
  cues: [{ id: "a", startMs: 0, endMs: 1000, text: "Hi", words: [{ id: "w", text: "Hi", startMs: 0, endMs: 1000, timingSource: "approximate" }] }],
}));

describe("caption rotation and opacity in the document", () => {
  it("starts with neither set, so old projects are untouched", () => {
    expect(DEFAULT_GLOBAL_STYLE.rotationDeg).toBeUndefined();
    expect(DEFAULT_GLOBAL_STYLE.opacity).toBeUndefined();
  });
  it("sets, validates and undoes as one step", () => {
    const state = stateWith();
    const rotated = captionEditorReducer(state, { type: "setGlobalStyleProperty", property: "rotationDeg", value: -12 });
    expect(rotated.present.globalStyle.rotationDeg).toBe(-12);
    const faded = captionEditorReducer(rotated, { type: "setGlobalStyleProperty", property: "opacity", value: 0.5 });
    expect(validateDocument(faded.present, 1000).valid).toBe(true);
    expect(captionEditorReducer(faded, { type: "undo" }).present.globalStyle.opacity).toBeUndefined();
  });
  it("saves, reloads and rejects a stored value outside the allowed range", () => {
    const set = captionEditorReducer(stateWith(), { type: "setGlobalStyleProperty", property: "rotationDeg", value: 15 }).present;
    const stored = JSON.parse(JSON.stringify(persistedProjection(set)));
    expect(decodeDocument(stored, stored.version).globalStyle.rotationDeg).toBe(15);
    expect(() => decodeDocument({ ...stored, globalStyle: { ...stored.globalStyle, rotationDeg: 400 } }, stored.version)).toThrow();
    expect(() => decodeDocument({ ...stored, globalStyle: { ...stored.globalStyle, opacity: 0 } }, stored.version)).toThrow();
  });
  it("can be set for one caption only", () => {
    const next = captionEditorReducer(stateWith(), { type: "setCueStyleProperty", cueId: "a", property: "rotationDeg", value: 8 });
    expect(next.present.cues[0].styleOverride?.rotationDeg).toBe(8);
    expect(next.present.globalStyle.rotationDeg).toBeUndefined();
  });
  it("is saved when set, and left out when at the default", () => {
    const set = captionEditorReducer(captionEditorReducer(stateWith(), { type: "setGlobalStyleProperty", property: "rotationDeg", value: 15 }),
      { type: "setGlobalStyleProperty", property: "opacity", value: 0.7 }).present;
    expect(persistedProjection(set).globalStyle).toMatchObject({ rotationDeg: 15, opacity: 0.7 });
    const defaults = captionEditorReducer(captionEditorReducer(stateWith(), { type: "setGlobalStyleProperty", property: "rotationDeg", value: 0 }),
      { type: "setGlobalStyleProperty", property: "opacity", value: 1 }).present;
    const saved = persistedProjection(defaults).globalStyle;
    expect("rotationDeg" in saved).toBe(false);
    expect("opacity" in saved).toBe(false);
  });
  it("survives applying a template look", () => {
    const withTilt = captionEditorReducer(stateWith(), { type: "setGlobalStyleProperty", property: "rotationDeg", value: 9 });
    const next = captionEditorReducer(withTilt, { type: "applyTemplateColors", style: { ...DEFAULT_GLOBAL_STYLE, fillColor: "#ffffff" } } as never);
    expect(next.present.globalStyle.rotationDeg).toBe(9);
  });
});
