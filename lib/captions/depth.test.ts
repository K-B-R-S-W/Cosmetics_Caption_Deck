import { describe, expect, it } from "vitest";
import { DEFAULT_DESIGN, isDefaultDesign, needsCovers, needsPersonCutout, needsPresenter, resolveDesign, type DesignSettings } from "./design";
import { addCover, cardsOf, describeCover, lookedAt, carryDepths, copyDepth, coversOf, nextStep, stepOf, titleKey, withStep } from "./depth";
import type { CaptionCue } from "./document";

const all = (depth: string): DesignSettings => resolveDesign({ rules: [{ id: "all", target: { kind: "all" }, style: { depth, color: "#ff0000" } }] });
const cue = (id: string, startMs: number, endMs: number) => ({ id, startMs, endMs, text: "one two", words: [] }) as unknown as CaptionCue;

describe("how far back a caption sits", () => {
  it("moves one place at a time and stops at both ends", () => {
    expect(nextStep("front", 1)).toBe("middle");
    expect(nextStep("middle", 1)).toBe("behind");
    expect(nextStep("behind", 1)).toBeNull();
    expect(nextStep("behind", -1)).toBe("middle");
    expect(nextStep("front", -1)).toBeNull();
  });
  it("starts from what the instructions say, and a choice wins over them", () => {
    expect(stepOf(DEFAULT_DESIGN, "a")).toBe("front");
    expect(stepOf(all("behind"), "a")).toBe("behind");
    const moved = withStep(all("behind"), ["a"], "front");
    expect(stepOf(moved, "a")).toBe("front");
    expect(stepOf(moved, "b")).toBe("behind");
    expect(moved.rules).toEqual(all("behind").rules);
  });
  it("leaves nothing behind when moved back to where it started", () => {
    const there = withStep(DEFAULT_DESIGN, ["a", "b"], "behind");
    expect(isDefaultDesign(there)).toBe(false);
    expect(isDefaultDesign(withStep(there, ["a", "b"], "front"))).toBe(true);
  });
  it("keeps a caption still when its instruction moves from behind to the front", () => {
    expect(withStep(all("behind-to-front"), ["a"], "front").depths).toEqual({ a: "front" });
  });
  it("moves a title on its own", () => {
    const titled = resolveDesign({ behind: [{ cueId: "a", text: "HI", y: 0.2 }] });
    expect(stepOf(titled, titleKey("a"))).toBe("behind");
    const moved = withStep(titled, [titleKey("a")], "middle");
    expect(stepOf(moved, "a")).toBe("front");
    expect(needsPresenter(moved)).toBe(true);
  });
  it("only loads the models it needs", () => {
    expect(needsPersonCutout(withStep(DEFAULT_DESIGN, ["a"], "behind"))).toBe(true);
    expect(needsPresenter(withStep(DEFAULT_DESIGN, ["a"], "behind"))).toBe(false);
    expect(needsPresenter(withStep(DEFAULT_DESIGN, ["a"], "middle"))).toBe(true);
    expect(needsPersonCutout(withStep(all("behind"), ["a"], "front"))).toBe(true);
  });
  it("reads saved choices back and drops damaged ones", () => {
    const saved = resolveDesign(JSON.parse(JSON.stringify({ depths: { a: "middle", b: "sideways", c: 4 }, presenter: { x: 0.5, y: 2 }, heads: { a: 0.2 }, headsVersion: 2 })));
    expect(saved.depths).toEqual({ a: "middle" });
    expect(saved.presenter).toBeUndefined();
    expect(saved.headsVersion).toBe(2);
    expect(resolveDesign({ presenter: { x: 0.5, y: 0.4 } }).presenter).toEqual({ x: 0.5, y: 0.4 });
  });
});

describe("what else the last step goes behind", () => {
  const covers = { a: [{ x: 0.1, y: 0.3, size: 0.2, color: [1, 2, 3] as const, hand: true as const }], b: [] };
  it("is read back, and used only on the last step", () => {
    const design = resolveDesign({ covers: { ...covers, c: [{ x: 3, y: 0 }], d: { x: 0, y: 0 } }, depths: { a: "behind", b: "behind" } });
    expect(design.covers).toEqual({ ...covers, c: [] });
    expect(coversOf(design, ["a", "b"])).toEqual(covers.a);
    expect(needsCovers(design)).toBe(true);
    expect(needsCovers(withStep(design, ["a"], "middle"))).toBe(false);
    expect(coversOf(withStep(design, ["a"], "middle"), ["a"])).toEqual([]);
  });
  it("picture cards count on the middle step too, where the caption goes over them", () => {
    const card = { x: 0.2, y: 0.3, box: [0.1, 0.2, 0.3, 0.4] as const };
    const own = { x: 0.5, y: 0.5, own: true as const };
    const design = resolveDesign({ covers: { a: [card, own, { x: 0.1, y: 0.1, box: [0.4, 0, 0.2, 1] }] }, depths: { a: "middle" } });
    expect(design.covers!.a).toEqual([card, own, { x: 0.1, y: 0.1 }]);
    expect(cardsOf(design, ["a"])).toEqual([card]);
    expect(needsCovers(design)).toBe(true);
    expect(cardsOf(withStep(design, ["a"], "behind"), ["a"])).toEqual([]);
    expect(needsCovers(withStep(design, ["a"], "front"))).toBe(false);
  });
  it("keeps the newest six that were pointed at", () => {
    const design = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7].reduce((all, x) => addCover(all, "a", { x, y: 0 }), resolveDesign({}));
    expect(design.covers!.a.map((cover) => cover.x)).toEqual([0.2, 0.3, 0.4, 0.5, 0.6, 0.7]);
  });
  it("learns what a point looks like, unless it was undone meanwhile", () => {
    const known = { x: 0.1, y: 0, size: 0.2, color: [1, 2, 3] as const, hand: true as const };
    const design = addCover(resolveDesign({}), "a", { x: 0.1, y: 0, hand: true });
    expect(describeCover(design, "a", known).covers).toEqual({ a: [{ ...known, early: true }] });
    expect(describeCover(resolveDesign({}), "a", known).covers).toBeUndefined();
    expect(describeCover(addCover(resolveDesign({}), "a", { x: 0.5, y: 0 }), "a", known).covers).toEqual({ a: [{ x: 0.5, y: 0, early: true }] });
  });
  it("knows a caption that was only pointed at was not looked at yet", () => {
    const pointed = addCover(resolveDesign({}), "a", { x: 0.1, y: 0, hand: true });
    expect(lookedAt(pointed, "a")).toBe(false);
    expect(lookedAt(resolveDesign(JSON.parse(JSON.stringify(pointed))), "a")).toBe(false);
    expect(lookedAt(addCover(resolveDesign({ covers: { a: [] } }), "a", { x: 0.1, y: 0, hand: true }), "a")).toBe(true);
  });
  it("follows a split or a copy when an instruction for every caption sends them back", () => {
    const before = { cues: [cue("a", 0, 2000)], smartStyle: { design: { rules: [{ id: "r", target: { kind: "all" }, style: { depth: "behind" } }], covers } } };
    const after = carryDepths(before, { ...before, cues: [cue("a", 0, 1000), cue("a2", 1000, 2000)] });
    expect(after.smartStyle.design).toEqual({ ...before.smartStyle.design, covers: { ...covers, a2: covers.a } });
    expect((copyDepth(before, "a", "z").smartStyle.design as unknown as DesignSettings).covers).toEqual({ ...covers, z: covers.a });
  });
  it("follows a split when it was pointed at by hand", () => {
    const before = { cues: [cue("a", 0, 2000)], smartStyle: { design: { depths: { a: "behind" }, covers } } };
    const after = carryDepths(before, { ...before, cues: [cue("a", 0, 1000), cue("a2", 1000, 2000)] });
    expect((after.smartStyle.design as unknown as DesignSettings).covers).toEqual({ ...covers, a2: covers.a });
  });
});

describe("captions that are split, regrouped or copied", () => {
  const document = (cues: CaptionCue[]) => ({ cues, smartStyle: { design: { depths: { a: "middle" } } } });
  it("carries the place to both halves of a split", () => {
    const before = document([cue("a", 0, 2000), cue("b", 2000, 3000)]);
    const after = { ...before, cues: [cue("a", 0, 1000), cue("a2", 1000, 2000), cue("b", 2000, 3000)] };
    expect((carryDepths(before, after).smartStyle.design as unknown as DesignSettings).depths).toEqual({ a: "middle", a2: "middle" });
  });
  it("does not touch captions elsewhere, or a project without choices", () => {
    const before = document([cue("a", 0, 2000)]);
    const after = { ...before, cues: [cue("a", 0, 2000), cue("n", 2000, 3000)] };
    expect(carryDepths(before, after)).toBe(after);
    const plain = { cues: [cue("x", 0, 1)], smartStyle: undefined };
    expect(carryDepths(before, plain)).toBe(plain);
  });
  it("copies the place to a duplicate", () => {
    const copied = copyDepth(document([cue("a", 0, 1)]), "a", "z");
    expect((copied.smartStyle.design as unknown as DesignSettings).depths).toEqual({ a: "middle", z: "middle" });
  });
});
