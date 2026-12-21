import { describe, expect, it } from "vitest";
import { captionEditorReducer, createCaptionEditorState, createProjectDocument } from "@/lib/captions";
import { decodeDocument, persistedProjection } from "@/lib/projects/projectDocument";
import { renderCaptionsOf } from "./layers";
import {
  SMART_PACK_LOOKS, activeMarks, emphasisFor, isDefaultSmartStyle, resolveSmartStyle,
  type SmartStyleSettings,
} from "./smartStyle";

const settings = (over: Partial<SmartStyleSettings> = {}): SmartStyleSettings => ({
  enabled: true, pack: "pop", level: "some", off: [],
  marks: [{ cueId: "a", line: 0.8, words: [{ i: 0, w: "Big", score: 0.9 }, { i: 2, w: "sale!", score: 0.6 }, { i: 3, w: "now", score: 0.4 }] }],
  ...over,
});

describe("resolveSmartStyle", () => {
  it("falls back to off for missing or damaged data", () => {
    expect(resolveSmartStyle(undefined).enabled).toBe(false);
    const bad = resolveSmartStyle({ enabled: "yes", pack: "nope", level: 3, marks: [null, { cueId: 4 }, { cueId: "a", words: [{ i: -1, w: "x", score: 2 }, { i: 1, w: "ok", score: 7 }] }], off: [1, "a:1"] });
    expect(bad).toMatchObject({ enabled: false, pack: "pop", level: "some", off: ["a:1"] });
    expect(bad.marks).toEqual([{ cueId: "a", line: 0, words: [{ i: 1, w: "ok", score: 1 }] }]);
  });
  it("treats nothing switched on and nothing found as the default", () => {
    expect(isDefaultSmartStyle(resolveSmartStyle(undefined))).toBe(true);
    expect(isDefaultSmartStyle(settings())).toBe(false);
  });
});

describe("emphasisFor", () => {
  it("picks words by level and respects the per-caption cap", () => {
    const text = "Big deal sale! now";
    expect(emphasisFor(settings({ level: "few" }), "a", text)?.scales).toEqual([SMART_PACK_LOOKS.pop.wordScale, 1, 1, 1]);
    const some = emphasisFor(settings({ level: "some" }), "a", text)!;
    expect(some.colors).toEqual([SMART_PACK_LOOKS.pop.color, null, SMART_PACK_LOOKS.pop.color, null]);
    const many = emphasisFor(settings({ level: "many" }), "a", text)!;
    expect(many.colors.filter(Boolean)).toHaveLength(3);
  });
  it("scales the whole line for a key line", () => {
    const e = emphasisFor(settings({ level: "some" }), "a", "Big deal sale! now")!;
    expect(e.scales[1]).toBeCloseTo(SMART_PACK_LOOKS.pop.lineScale);
  });
  it("ignores a word that was edited, and anything switched off", () => {
    expect(emphasisFor(settings({ level: "few", marks: [{ cueId: "a", line: 0, words: [{ i: 0, w: "Big", score: 0.9 }] }] }), "a", "Small deal")).toBeNull();
    expect(emphasisFor(settings({ level: "few", off: ["a:0", "a:L"] }), "a", "Big deal sale! now")).toBeNull();
  });
  it("matches words regardless of punctuation and case", () => {
    expect(emphasisFor(settings({ level: "some" }), "a", "big deal Sale now")?.colors[2]).toBe(SMART_PACK_LOOKS.pop.color);
  });
  it("works with Sinhala words, and notices when one is edited", () => {
    const sinhala = settings({ level: "some", marks: [{ cueId: "a", line: 0, words: [{ i: 1, w: "විතරක්", score: 0.9 }] }] });
    expect(emphasisFor(sinhala, "a", "අද විතරක්! discount")?.colors[1]).toBe(SMART_PACK_LOOKS.pop.color);
    // Only a vowel sign differs: still a different word.
    expect(emphasisFor(sinhala, "a", "අද විතරක discount")).toBeNull();
  });
  it("does nothing while switched off or for unmarked captions", () => {
    expect(emphasisFor(settings({ enabled: false }), "a", "Big deal sale now")).toBeNull();
    expect(emphasisFor(settings(), "other", "Big deal")).toBeNull();
  });
});

describe("activeMarks", () => {
  it("lists what is on screen and can include what was switched off", () => {
    const cues = [{ id: "a", text: "Big deal sale! now" }];
    expect(activeMarks(settings({ level: "some" }), cues).map((m) => m.key)).toEqual(["a:L", "a:0", "a:2"]);
    expect(activeMarks(settings({ off: ["a:0"] }), cues).map((m) => m.key)).toEqual(["a:L", "a:2"]);
    expect(activeMarks(settings({ off: ["a:0"] }), cues, true).map((m) => m.key)).toContain("a:0");
  });
});

describe("through the document", () => {
  const start = () => createCaptionEditorState(createProjectDocument({
    cues: [{ id: "a", startMs: 0, endMs: 2000, text: "Big deal sale! now", words: [] }],
  }));
  it("is set, undone and removed by the effect command, and drawn by renderCaptionsOf", () => {
    const on = captionEditorReducer(start(), { type: "setProjectEffect", key: "smartStyle", value: settings() as unknown as Record<string, unknown> });
    expect(on.present.smartStyle).toBeDefined();
    expect(renderCaptionsOf(on.present)[0].emphasis?.scales[0]).toBeGreaterThan(1);
    expect(captionEditorReducer(on, { type: "undo" }).present.smartStyle).toBeUndefined();
    const off = captionEditorReducer(on, { type: "setProjectEffect", key: "smartStyle", value: null });
    expect("smartStyle" in off.present).toBe(false);
    expect(renderCaptionsOf(off.present)[0].emphasis).toBeUndefined();
  });
  it("survives saving and loading", () => {
    const on = captionEditorReducer(start(), { type: "setProjectEffect", key: "smartStyle", value: settings() as unknown as Record<string, unknown> });
    const saved = JSON.parse(JSON.stringify(persistedProjection(on.present)));
    expect(saved.version).toBe(18);
    expect(resolveSmartStyle(decodeDocument(saved, 18).smartStyle)).toMatchObject({ enabled: true, pack: "pop", level: "some" });
  });
});
