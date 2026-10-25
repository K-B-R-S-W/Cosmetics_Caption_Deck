import { describe, expect, it } from "vitest";
import { canonicalStructuralEqual, STRUCTURAL_NUMBER_TOLERANCE } from "./structuralEqual";

describe("canonicalStructuralEqual", () => {
  it("ignores object insertion order recursively", () => {
    expect(canonicalStructuralEqual(
      { style: { fill: "white", size: 0.05 }, transition: { speed: 1 } },
      { transition: { speed: 1 }, style: { size: 0.05, fill: "white" } },
    )).toBe(true);
  });

  it("uses a small relative numeric tolerance without hiding material changes", () => {
    expect(canonicalStructuralEqual(
      { x: 0.5, duration: 1_000 },
      { duration: 1_000 + STRUCTURAL_NUMBER_TOLERANCE / 2, x: 0.5 + 1e-8 },
    )).toBe(true);
    expect(canonicalStructuralEqual({ x: 0.5 }, { x: 0.501 })).toBe(false);
  });

  it("keeps array order and exact key sets significant", () => {
    expect(canonicalStructuralEqual({ values: [1, 2] }, { values: [2, 1] })).toBe(false);
    expect(canonicalStructuralEqual({ value: 1 }, { value: 1, extra: true })).toBe(false);
  });

  it("compares new transition effects structurally and order-independently", () => {
    expect(canonicalStructuralEqual(
      { transition: { effect: "blur-in", entranceDurationMs: 600, speed: 1 } },
      { transition: { speed: 1, effect: "blur-in", entranceDurationMs: 600 } },
    )).toBe(true);
    expect(canonicalStructuralEqual(
      { transition: { effect: "blur-in", entranceDurationMs: 600, speed: 1 } },
      { transition: { effect: "glitch", entranceDurationMs: 600, speed: 1 } },
    )).toBe(false);
    expect(canonicalStructuralEqual(
      { transition: { effect: "typewriter", entranceDurationMs: 600, speed: 1 } },
      { transition: { speed: 1, entranceDurationMs: 600, effect: "typewriter" } },
    )).toBe(true);
  });

  it("compares sweep settings structurally with numeric tolerance", () => {
    expect(canonicalStructuralEqual(
      { highlight: { mode: "sweep", direction: "ltr", featherEm: 0.2 } },
      { highlight: { featherEm: 0.2 + 1e-8, direction: "ltr", mode: "sweep" } },
    )).toBe(true);
    expect(canonicalStructuralEqual(
      { highlight: { mode: "sweep", direction: "ltr", featherEm: 0.2 } },
      { highlight: { mode: "sweep", direction: "rtl", featherEm: 0.2 } },
    )).toBe(false);
  });

  it("includes cue highlight overrides in structural equality", () => {
    const left = { cue: { id: "cue-1", highlightOverride: {
      mode: "sweep", featherEm: 0.2, direction: "ltr",
    } } };
    expect(canonicalStructuralEqual(left, { cue: { highlightOverride: {
      direction: "ltr", featherEm: 0.2 + 1e-8, mode: "sweep",
    }, id: "cue-1" } })).toBe(true);
    expect(canonicalStructuralEqual(left, { cue: { ...left.cue, highlightOverride: {
      ...left.cue.highlightOverride, mode: "active-word",
    } } })).toBe(false);
  });
});
