import { describe, expect, it } from "vitest";

import { DEFAULT_DESIGN, headsWanted, resolveDesign, resolveSavedDesign, savedDesignOf, withSavedDesign } from "./design";
import { applyPlanRules, validatePlans } from "./designPrompt";
import { locateRule, resolveRuleStyle, similarity, type Rule } from "./scene";
import { captionEditorReducer, createCaptionEditorState } from "./commands";
import { createProjectDocument } from "./document";
import { applyStageEdit, cleanPatch, hitAt, nearestCorner } from "../editor/stagePick";
import { loopAt, poseAt } from "../renderer/keyframes";
import { noise, shineAt } from "../renderer/effects";
import { splitScene } from "../renderer/sceneSplit";

const words = (cueId: string, from: number, to: number, text: string, atMs = 0): Rule => ({ id: `r-${text}`, target: { kind: "words", cueId, from, to, text, atMs }, style: { color: "#ff0000" } });

describe("retyped words keep their instruction", () => {
  it("follows a small retype in the same caption", () => {
    const rule = words("a", 2, 3, "50% off", 1000);
    expect(locateRule(rule, [{ cueId: "a", text: "today only 60% off everything", startMs: 1000 }])).toEqual([{ cueId: "a", from: 2, to: 3 }]);
  });
  it("lets go when nothing close is left", () => {
    const rule = words("a", 2, 3, "50% off", 1000);
    expect(locateRule(rule, [{ cueId: "a", text: "free delivery islandwide now", startMs: 1000 }])).toBeNull();
  });
  it("never guesses for very short words", () => {
    const rule = words("a", 0, 0, "Rs", 0);
    expect(locateRule(rule, [{ cueId: "a", text: "Rx now", startMs: 0 }])).toBeNull();
  });
  it("scores similarity from 0 to 1", () => {
    expect(similarity("Glutathione", "glutathione")).toBe(1);
    expect(similarity("abc", "xyz")).toBe(0);
    expect(similarity("50% off", "60% off")).toBeGreaterThan(0.6);
  });
});

describe("new instruction fields", () => {
  it("keeps valid keyframes, effects, exit and loop and drops the rest", () => {
    const style = resolveRuleStyle({
      exit: "left", loop: "pulse", loopSpeed: 9, effects: ["fire", "fire", "nope", "sparkles"], effectArea: "screen", opacity: 0.05,
      keys: [{ at: 1, y: 2, ease: "bounce" }, { at: "x" }, { at: 0.5 }, { at: 2, from: "end", color: "#ABCDEF" }],
    });
    expect(style).toMatchObject({ exit: "left", loop: "pulse", loopSpeed: 4, effects: ["fire", "sparkles"], effectArea: "screen", opacity: 0.1 });
    expect(style.keys).toHaveLength(2);
    expect(style.keys?.[0]).toMatchObject({ at: 1, y: 0.95, ease: "bounce" });
    expect(style.keys?.[1]).toMatchObject({ at: 2, from: "end", color: "#abcdef" });
  });
});

describe("keyframes", () => {
  const base = { x: 0.5, y: 0.5, size: 1, rotation: 0, opacity: 1 };
  it("moves from the base to each step in turn", () => {
    const keys = [{ id: "a", at: 1, y: 0.2, ease: "linear" as const }, { id: "b", at: 2, y: 0.4, ease: "linear" as const }];
    expect(poseAt(base, keys, 0, 5).y).toBeCloseTo(0.5);
    expect(poseAt(base, keys, 0.5, 5).y).toBeCloseTo(0.35);
    expect(poseAt(base, keys, 1.5, 5).y).toBeCloseTo(0.3);
    expect(poseAt(base, keys, 3, 5).y).toBeCloseTo(0.4);
  });
  it("counts steps from the end when asked", () => {
    const keys = [{ id: "a", at: 1, from: "end" as const, size: 2, ease: "linear" as const }];
    expect(poseAt(base, keys, 1.5, 4).size).toBeCloseTo(1.5);
    expect(poseAt(base, keys, 3.5, 4).size).toBeCloseTo(2);
  });
  it("blends colours", () => {
    expect(poseAt({ ...base, color: "#000000" }, [{ id: "a", at: 2, color: "#ffffff", ease: "linear" }], 1, 4).color).toBe("#808080");
  });
  it("repeats loops and rests without one", () => {
    expect(loopAt(undefined, 1, 3, 40)).toMatchObject({ dx: 0, dy: 0, scale: 1 });
    expect(loopAt("pulse", 1, 0.25, 40).scale).toBeCloseTo(1.06);
  });
});

describe("effects", () => {
  it("are the same for the same moment", () => {
    expect(noise(7, 3)).toBe(noise(7, 3));
    expect(noise(7, 3)).not.toBe(noise(7, 4));
    expect(shineAt(0)).toBeCloseTo(-0.3);
    expect(shineAt(2)).toBeCloseTo(shineAt(0));
  });
});

describe("head heights", () => {
  const cues = [{ id: "a", text: "hello there", startMs: 0 }, { id: "b", text: "50% off today", startMs: 3000 }, { id: "c", text: " ", startMs: 6000 }];
  it("wants every caption with words when all captions go behind", () => {
    const design = resolveDesign({ rules: [{ id: "all", target: { kind: "all" }, style: { depth: "behind" } }] });
    expect(headsWanted(design, cues)).toEqual(["a", "b"]);
  });
  it("wants only the captions of words that go behind, and none with a height of their own", () => {
    const design = resolveDesign({ rules: [
      { id: "w", target: { kind: "words", cueId: "b", from: 0, to: 1, text: "50% off", atMs: 3000 }, style: { depth: "behind-to-front" } },
      { id: "v", target: { kind: "words", cueId: "a", from: 0, to: 0, text: "hello", atMs: 0 }, style: { depth: "behind", y: 0.3 } },
    ] });
    expect(headsWanted(design, cues)).toEqual(["b"]);
  });
  it("places behind captions at their own measured height", () => {
    const { pieces } = splitScene([{ id: "all", target: { kind: "all" }, style: { depth: "behind" } }],
      [{ cueId: "a", t: "hello there", s: 0, e: 2 }, { cueId: "b", t: "more words", s: 2, e: 4 }], { a: 0.3 });
    expect(pieces.map((piece) => piece.style.y)).toEqual([0.3, 0.12]);
    expect(pieces[0].ruleId).toBe("all");
  });
  it("keeps the measured heights and drops broken ones", () => {
    expect(resolveDesign({ heads: { a: 0.3, b: "x", c: 5 } }).heads).toEqual({ a: 0.3, c: 0.95 });
  });
});

describe("saving measured heights", () => {
  it("adds no undo step", () => {
    const state = createCaptionEditorState(createProjectDocument({ cues: [] }));
    const next = captionEditorReducer(state, { type: "setProjectEffect", key: "smartStyle", quiet: true, value: { design: { heads: { a: 0.2 } } } });
    expect(next.past).toBe(state.past);
    expect(next.present).not.toBe(state.present);
  });
});

describe("several options from one prompt", () => {
  const cues = [{ id: "a", text: "only Rs 500 today", startMs: 0, endMs: 2000 }];
  it("keeps up to three different options with names", () => {
    const plans = validatePlans({ options: [
      { name: "Red", changes: [{ op: "set", scope: "all", color: "#ff0000" }] },
      { name: "Same red", changes: [{ op: "set", scope: "all", color: "#ff0000" }] },
      { name: "Neon", look: "neon", changes: [] },
      { name: "Gold", look: "gold-3d", changes: [] },
      { name: "Too many", look: "clean", changes: [] },
    ], cannotDo: "No music." }, cues, []);
    expect(plans.map((plan) => plan.name)).toEqual(["Red", "Neon"]);
    expect(plans.every((plan) => plan.cannotDo === "No music.")).toBe(true);
  });
  it("starts a whole new design from nothing, so old sizes cannot leak in", () => {
    const old: Rule = { id: "all", target: { kind: "all" }, style: { size: 0.4, x: 0.8 } };
    const [plan] = validatePlans({ options: [{ name: "Party", fresh: true, changes: [{ op: "set", scope: "all", color: "#ff00aa" }] }] }, cues, [old]);
    expect(plan.fresh).toBe(true);
    expect(applyPlanRules([old], plan)).toEqual([{ id: "all", target: { kind: "all" }, style: { color: "#ff00aa" } }]);
    const [followUp] = validatePlans({ changes: [{ op: "set", scope: "all", color: "#ff00aa" }] }, cues, [old]);
    expect(applyPlanRules([old], followUp)[0].style).toEqual({ size: 0.4, x: 0.8, color: "#ff00aa" });
  });
  it("reads a single plain answer as one option", () => {
    expect(validatePlans({ changes: [{ op: "set", scope: "words", caption: 1, words: "Rs 500", effects: ["sparkles"] }] }, cues, [])[0].set[0].style.effects).toEqual(["sparkles"]);
  });
});

describe("saved designs", () => {
  it("keep the template, brand and all-captions look, never word instructions", () => {
    const design = resolveDesign({
      look: "neon", brand: { copper: "#112233" }, highlight: "mine",
      rules: [{ id: "all", target: { kind: "all" }, style: { color: "#ff0000" } }, words("a", 0, 0, "hello")],
    });
    const saved = savedDesignOf(design);
    expect(saved).toMatchObject({ look: "neon", highlight: "mine", all: { color: "#ff0000" } });
    expect(saved.brand?.copper).toBe("#112233");
    expect(JSON.stringify(saved)).not.toContain("hello");
    expect(resolveSavedDesign(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  });
  it("replace the look but keep this video's word instructions", () => {
    const mine = resolveDesign({ rules: [words("a", 0, 0, "hello")], brand: { copper: "#000000" } });
    const used = withSavedDesign(mine, { ...savedDesignOf(DEFAULT_DESIGN), look: "gold-3d", all: { size: 1.2 } });
    expect(used.look).toBe("gold-3d");
    expect(used.brand).toBeUndefined();
    expect(used.rules.map((rule) => rule.target.kind)).toEqual(["all", "words"]);
  });
  it("refuse junk", () => {
    expect(resolveSavedDesign("x")).toBeNull();
    expect(resolveSavedDesign([])).toBeNull();
  });
});

describe("moving pieces on the preview", () => {
  const hits = [
    { kind: "rule" as const, id: "all", centerX: 100, centerY: 100, width: 100, height: 20, rotation: 0 },
    { kind: "badge" as const, id: "b", centerX: 110, centerY: 100, width: 20, height: 20, rotation: 0 },
  ];
  it("picks the topmost thing under the point, allowing for tilt", () => {
    expect(hitAt(hits, 110, 100)?.id).toBe("b");
    expect(hitAt(hits, 60, 100)?.id).toBe("all");
    expect(hitAt(hits, 300, 300)).toBeNull();
    expect(hitAt([{ ...hits[0], rotation: 90 }], 100, 145)?.id).toBe("all");
  });
  it("snaps badges to the nearest corner and keeps values in range", () => {
    expect(nearestCorner(10, 900, 720, 1280)).toBe("bottom-left");
    expect(cleanPatch({ x: 2, size: 0.1, rotation: 80 })).toEqual({ x: 0.95, size: 0.4, rotation: 45 });
  });
  it("applies a move to the right thing only", () => {
    const design = resolveDesign({ rules: [{ id: "all", target: { kind: "all" }, style: {} }, words("a", 0, 0, "hello")] });
    const moved = applyStageEdit(design, { kind: "rule", id: "all", patch: { x: 0.3, y: 0.2 } });
    expect(moved.rules[0].style).toEqual({ x: 0.3, y: 0.2 });
    expect(moved.rules[1]).toBe(design.rules[1]);
    expect(applyStageEdit(design, null)).toBe(design);
  });
  it("carries keyframe steps along, so a step never undoes a resize, move or turn", () => {
    const design = resolveDesign({ rules: [{ id: "w", target: { kind: "all" }, style: { size: 2, x: 0.5, rotation: 0, keys: [{ at: 1, size: 3, x: 0.6, rotation: 10 }, { at: 2, y: 0.4 }] } }] });
    const [moved] = applyStageEdit(design, { kind: "rule", id: "w", patch: { size: 1, x: 0.3, rotation: 5 } }).rules;
    expect(moved.style).toMatchObject({ size: 1, x: 0.3, rotation: 5 });
    expect(moved.style.keys?.[0]).toMatchObject({ size: 1.5, x: 0.4, rotation: 15 });
    expect(moved.style.keys?.[1]).toMatchObject({ y: 0.4 });
  });
  it("resizes the words and their steps together, even from the smallest size", () => {
    const design = resolveDesign({ rules: [{ id: "w", target: { kind: "all" }, style: { size: 0.4, keys: [{ at: 1, size: 1.86 }] } }] });
    const [smaller] = applyStageEdit(design, { kind: "rule", id: "w", patch: { scale: 0.5 } }).rules;
    expect(smaller.style.size).toBe(0.4);
    expect(smaller.style.keys?.[0].size).toBe(0.93);
    const [bigger] = applyStageEdit(design, { kind: "rule", id: "w", patch: { scale: 2 } }).rules;
    expect(bigger.style).toMatchObject({ size: 0.8, keys: [{ size: 3.72 }] });
    // Shown at half its asked size because of the frame: a small shrink starts from what is seen.
    const [seen] = applyStageEdit(design, { kind: "rule", id: "w", patch: { scale: 0.9, fit: 0.5 } }).rules;
    expect(seen.style.keys?.[0].size).toBe(0.84);
  });
});
