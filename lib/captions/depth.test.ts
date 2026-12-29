import { describe, expect, it } from "vitest";
import { DEFAULT_DESIGN, isDefaultDesign, needsPersonCutout, needsPresenter, resolveDesign, type DesignSettings } from "./design";
import { carryDepths, copyDepth, nextStep, stepOf, titleKey, withStep } from "./depth";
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
