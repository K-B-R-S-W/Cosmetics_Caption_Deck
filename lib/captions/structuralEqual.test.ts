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
});
