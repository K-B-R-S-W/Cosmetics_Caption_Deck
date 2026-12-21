import { describe, expect, it } from "vitest";
import { captionEditorReducer, createCaptionEditorState, createProjectDocument } from "@/lib/captions";
import { decodeDocument, persistedProjection } from "@/lib/projects/projectDocument";
import {
  DEFAULT_DESIGN, GOOD_COMBOS, TEMPLATES, fallbackKeyWord, isGoodCombo, resolveDesign, suggestBadges, surpriseCombo,
} from "./design";
import { validateDesignChoice } from "./designPrompt";
import { renderCaptionsOf } from "./layers";
import { renderEffectsOf } from "./renderEffects";
import { resolveSmartStyle } from "./smartStyle";

const cue = (id: string, startMs: number, text: string) => ({ id, startMs, endMs: startMs + 2000, text, words: [] });
const smart = (design: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  enabled: true, pack: "pop", level: "some", off: [], marks: [{ cueId: "a", line: 0.9, words: [{ i: 1, w: "50%", score: 0.95 }] }], design, ...extra,
});
const project = (smartStyle?: Record<string, unknown>) => createProjectDocument({
  cues: [cue("a", 0, "Get 50% off today"), cue("b", 3000, "Free delivery islandwide")], ...(smartStyle ? { smartStyle } : {}),
});

describe("design settings", () => {
  it("falls back to plain for missing or damaged data and clamps values", () => {
    expect(resolveDesign(undefined)).toEqual(DEFAULT_DESIGN);
    const bad = resolveDesign({ layout: "x", look: 4, behind: [{ cueId: "a", text: "  ", y: 2 }, { cueId: "b", text: "HI", y: 9 }], badges: [{ id: "1", text: "t", startMs: 5, endMs: 1 }] });
    expect(bad).toMatchObject({ layout: "standard", look: "none", badges: [], behind: [{ cueId: "b", text: "HI", y: 0.45 }] });
  });
  it("offers only good named combinations, and surprise always changes something", () => {
    for (const template of TEMPLATES) expect(isGoodCombo(template), template.id).toBe(true);
    expect(GOOD_COMBOS.length).toBeGreaterThan(60);
    for (const r of [0, 0.5, 0.999]) {
      const next = surpriseCombo(TEMPLATES[0], () => r);
      expect(next.layout !== TEMPLATES[0].layout || next.look !== TEMPLATES[0].look).toBe(true);
    }
  });
  it("picks a number, else the longest word", () => {
    expect(fallbackKeyWord("save 20% now")).toBe(1);
    expect(fallbackKeyWord("අද විතරක් නොමිලේ")).toBe(1);
  });
  it("suggests only offers that are actually in the captions", () => {
    const found = suggestBadges([cue("a", 0, "Get 50% off"), cue("b", 3000, "රු. 5,000ට delivery නොමිලේ"), cue("c", 6000, "Thanks")]);
    expect(found.map((badge) => badge.text)).toEqual(["50% OFF", "Rs. 5,000", "Free delivery"]);
    expect(found[0]).toMatchObject({ startMs: 0, endMs: 2000 });
  });
  it("only accepts a design made from our own parts", () => {
    expect(validateDesignChoice({ layout: "two-level", look: "neon", motion: "pop", zoom: true })).toMatchObject({ background: "off", zoom: true, sound: false });
    expect(validateDesignChoice({ layout: "<script>", look: "neon", motion: "pop" })).toBeNull();
  });
});

describe("design in the project", () => {
  it("is saved with the project, even with highlighting off and no marks", () => {
    const state = captionEditorReducer(createCaptionEditorState(project()), {
      type: "setProjectEffect", key: "smartStyle",
      value: { enabled: false, pack: "pop", level: "some", marks: [], off: [], design: { ...DEFAULT_DESIGN, layout: "two-level", look: "gold-3d" } },
    });
    const saved = JSON.parse(JSON.stringify(persistedProjection(state.present)));
    expect(saved.version).toBe(18);
    expect(resolveSmartStyle(decodeDocument(saved, 18).smartStyle).design).toMatchObject({ layout: "two-level", look: "gold-3d" });
  });
  it("gives design layouts the key word", () => {
    const captions = renderCaptionsOf(project(smart({ layout: "two-level" }, { enabled: false })));
    expect(captions[0].keyWord).toBe(1);
    expect(captions[0].emphasis).toBeUndefined();
  });
  it("times zooms on key lines and sounds on key words and titles", () => {
    const effects = renderEffectsOf(project(smart({ zoom: true, sound: true, behind: [{ cueId: "b", text: "FREE", y: 0.1 }] })));
    expect(effects.zooms).toEqual([{ s: 0, e: 2 }]);
    expect(effects.sounds.map((event) => [event.at, event.kind])).toEqual([[0, "swoosh"], [3, "swoosh"]]);
    const quiet = renderEffectsOf(project(smart({ sound: true })));
    expect(quiet.sounds).toEqual([{ at: 0.5, kind: "pop" }]);
    expect(renderEffectsOf(project()).zooms).toEqual([]);
  });
});
