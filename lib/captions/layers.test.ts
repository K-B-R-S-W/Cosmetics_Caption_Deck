import { describe, expect, it } from "vitest";
import { captionEditorReducer, createCaptionEditorState, createProjectDocument, type CaptionCommand, type CaptionEditorState } from "@/lib/captions";
import { decodeDocument, persistedProjection } from "@/lib/projects/projectDocument";
import { BASE_LAYER_ID, MAX_LAYERS, layersOf, renderCaptionsOf } from "./layers";

const word = (id: string, text: string, startMs: number, endMs: number) => ({ id, text, startMs, endMs, timingSource: "approximate" as const });
const cue = (id: string, startMs: number, endMs: number, text = id) => ({ id, startMs, endMs, text, words: [word(`${id}-w`, text, startMs, endMs)] });
const start = (): CaptionEditorState => ({
  ...createCaptionEditorState(createProjectDocument({ cues: [cue("a", 0, 2000), cue("b", 2500, 4000)] })),
  videoDurationMs: 10_000,
});
const run = (state: CaptionEditorState, ...commands: CaptionCommand[]) => commands.reduce(captionEditorReducer, state);
const withTop = () => run(start(), { type: "addLayer", layerId: "top" });
const addTopCue = (state: CaptionEditorState, id = "t1", s = 500, e = 1500) =>
  run(state, { type: "onLayer", layerId: "top", command: { type: "loadTranscription", cues: [...(layersOf(state.present).find((l) => l.id === "top")?.cues ?? []), cue(id, s, e)] } });

describe("caption layers", () => {
  it("an old project has one plain layer and stores nothing extra", () => {
    const doc = start().present;
    expect(layersOf(doc)).toHaveLength(1);
    expect(layersOf(doc)[0].id).toBe(BASE_LAYER_ID);
    expect(doc.layers).toBeUndefined();
  });
  it("adds layers up to the limit, then says why not", () => {
    let state = start();
    for (let i = 1; i < MAX_LAYERS; i += 1) state = run(state, { type: "addLayer", layerId: `l${i}` });
    expect(layersOf(state.present)).toHaveLength(MAX_LAYERS);
    const refused = run(state, { type: "addLayer", layerId: "extra" });
    expect(refused.present).toBe(state.present);
    expect(refused.notice?.code).toBe("LAYER_LIMIT");
  });
  it("renames, hides and reorders, each as one undo step", () => {
    let state = run(withTop(), { type: "renameLayer", layerId: "top", name: "  Titles   here " });
    expect(layersOf(state.present)[1].name).toBe("Titles here");
    state = run(state, { type: "setLayerHidden", layerId: "top", hidden: true }, { type: "moveLayer", layerId: "top", direction: "back" });
    expect(layersOf(state.present).map((l) => l.id)).toEqual(["top", "base"]);
    expect(layersOf(state.present)[0].hidden).toBe(true);
    const undone = run(state, { type: "undo" });
    expect(layersOf(undone.present).map((l) => l.id)).toEqual(["base", "top"]);
  });
  it("cannot move past the ends and ignores unknown layers", () => {
    const state = withTop();
    expect(run(state, { type: "moveLayer", layerId: "top", direction: "front" }).present).toBe(state.present);
    expect(run(state, { type: "renameLayer", layerId: "nope", name: "x" }).present).toBe(state.present);
  });
  it("captions on a layer may overlap the base layer, but not each other", () => {
    let state = addTopCue(withTop());
    expect(layersOf(state.present)[1].cues).toHaveLength(1);
    expect(state.present.cues).toHaveLength(2);
    const clash = run(state, { type: "onLayer", layerId: "top", command: { type: "loadTranscription", cues: [cue("x", 0, 1000), cue("y", 500, 1500)] } });
    expect(clash.present).toBe(state.present);
  });
  it("a layer command leaves the base layer alone and undoes in one step", () => {
    const before = withTop();
    const state = addTopCue(before);
    expect(state.present.cues).toBe(before.present.cues);
    expect(layersOf(run(state, { type: "undo" }).present)[1].cues).toHaveLength(0);
  });
  it("deleting a layer removes its captions and can be undone; the base cannot be deleted", () => {
    const state = addTopCue(withTop());
    const deleted = run(state, { type: "deleteLayer", layerId: "top" });
    expect(layersOf(deleted.present)).toHaveLength(1);
    expect(deleted.present.layers).toBeUndefined();
    expect(layersOf(run(deleted, { type: "undo" }).present)[1].cues).toHaveLength(1);
    expect(run(state, { type: "deleteLayer", layerId: BASE_LAYER_ID }).present).toBe(state.present);
  });
  it("flatten merges layers that do not overlap and refuses ones that do", () => {
    const apart = addTopCue(withTop(), "t1", 4200, 4800);
    const flat = run(apart, { type: "flattenLayers" });
    expect(flat.present.cues.map((c) => c.id)).toEqual(["a", "b", "t1"]);
    expect(flat.present.layers).toBeUndefined();
    const overlapping = addTopCue(withTop());
    const refused = run(overlapping, { type: "flattenLayers" });
    expect(refused.present).toBe(overlapping.present);
    expect(refused.notice?.code).toBe("LAYERS_OVERLAP");
  });
  it("drawing order is back to front and skips hidden layers, for preview and export alike", () => {
    let state = addTopCue(withTop());
    expect(renderCaptionsOf(state.present).map((c) => c.t)).toEqual(["a", "b", "t1"]);
    state = run(state, { type: "moveLayer", layerId: "top", direction: "back" });
    expect(renderCaptionsOf(state.present).map((c) => c.t)).toEqual(["t1", "a", "b"]);
    state = run(state, { type: "setLayerHidden", layerId: "top", hidden: true });
    expect(renderCaptionsOf(state.present).map((c) => c.t)).toEqual(["a", "b"]);
  });
  it("survives saving and loading as a version 18 document", () => {
    const state = addTopCue(run(withTop(), { type: "renameLayer", layerId: "top", name: "Titles" }));
    const saved = persistedProjection(state.present);
    expect(saved.version).toBe(18);
    const loaded = decodeDocument(JSON.parse(JSON.stringify(saved)), 18);
    expect(layersOf(loaded)[1]).toMatchObject({ id: "top", name: "Titles", hidden: false });
    expect(layersOf(loaded)[1].cues).toHaveLength(1);
  });
  it("refuses a stored document with a broken layer list", () => {
    const saved = JSON.parse(JSON.stringify(persistedProjection(addTopCue(withTop()).present)));
    saved.layers[1].name = "";
    expect(() => decodeDocument(saved, 18)).toThrow();
  });
});

describe("moving a caption between layers", () => {
  it("moves a caption onto another layer at the same time, as one undo step", () => {
    const state = run(withTop(), { type: "moveCueToLayer", cueId: "b", toLayerId: "top" });
    expect(state.present.cues.map((c) => c.id)).toEqual(["a"]);
    expect(layersOf(state.present)[1].cues.map((c) => c.id)).toEqual(["b"]);
    expect(layersOf(state.present)[1].cues[0]).toMatchObject({ startMs: 2500, endMs: 4000 });
    expect(state.present.selectedCueId).toBe("b");
    expect(run(state, { type: "undo" }).present.cues.map((c) => c.id)).toEqual(["a", "b"]);
  });
  it("moves it back down", () => {
    const up = run(withTop(), { type: "moveCueToLayer", cueId: "a", toLayerId: "top" });
    expect(run(up, { type: "moveCueToLayer", cueId: "a", toLayerId: BASE_LAYER_ID }).present.cues.map((c) => c.id)).toEqual(["a", "b"]);
  });
  it("refuses when the other layer already has a caption at that time", () => {
    const busy = addTopCue(withTop(), "t1", 1000, 3000);
    const refused = run(busy, { type: "moveCueToLayer", cueId: "a", toLayerId: "top" });
    expect(refused.present).toBe(busy.present);
    expect(refused.notice?.code).toBe("LAYER_OCCUPIED");
  });
  it("ignores a move to the layer it is already on, and unknown captions or layers", () => {
    const state = withTop();
    expect(run(state, { type: "moveCueToLayer", cueId: "a", toLayerId: BASE_LAYER_ID }).present).toBe(state.present);
    expect(run(state, { type: "moveCueToLayer", cueId: "zzz", toLayerId: "top" }).notice?.code).toBe("LAYER_NOT_FOUND");
    expect(run(state, { type: "moveCueToLayer", cueId: "a", toLayerId: "nope" }).notice?.code).toBe("LAYER_NOT_FOUND");
  });
  it("choosing a caption on a layer is not an undo step", () => {
    const state = addTopCue(withTop());
    const before = state.past.length;
    const picked = run(state, { type: "onLayer", layerId: "top", command: { type: "selectCue", cueId: "t1" } });
    expect(picked.present.selectedCueId).toBe("t1");
    expect(picked.past).toHaveLength(before);
  });
});
