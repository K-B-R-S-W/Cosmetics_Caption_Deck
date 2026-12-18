import { describe, expect, it } from "vitest";
import { GRADE_LOOKS, NEUTRAL_GRADE, gradeFilter, gradeFromLook, gradeTint, isNeutralGrade, lookOf, resolveGrade } from "./grade";

describe("colour grade", () => {
  it("does nothing when neutral", () => {
    expect(isNeutralGrade(NEUTRAL_GRADE)).toBe(true);
    expect(gradeFilter(NEUTRAL_GRADE)).toBe("");
    expect(gradeTint(NEUTRAL_GRADE)).toBeNull();
  });
  it("turns sliders into one filter, leaving untouched ones out", () => {
    expect(gradeFilter({ ...NEUTRAL_GRADE, exposure: 0.2, saturation: -1 })).toBe("brightness(1.100) saturate(0.000)");
    expect(gradeFilter({ ...NEUTRAL_GRADE, contrast: -1 })).toBe("contrast(0.500)");
  });
  it("tints orange for warm and blue for cool, more for more", () => {
    const warm = gradeTint({ ...NEUTRAL_GRADE, warmth: 1 })!;
    const cool = gradeTint({ ...NEUTRAL_GRADE, warmth: -0.5 })!;
    expect(warm.color).not.toBe(cool.color);
    expect(warm.alpha).toBeCloseTo(0.3, 6);
    expect(cool.alpha).toBeCloseTo(0.15, 6);
  });
  it("every look matches itself and all values are in range", () => {
    for (const look of GRADE_LOOKS) {
      const grade = gradeFromLook(look.id);
      expect(lookOf(grade)).toBe(look.id);
      expect(resolveGrade(grade)).toEqual(grade);
    }
    expect(isNeutralGrade(gradeFromLook("natural"))).toBe(true);
  });
  it("is custom once a slider moves off a look", () => {
    expect(lookOf({ ...gradeFromLook("warm"), exposure: 0.9 })).toBe("custom");
  });
  it("clamps and repairs stored values", () => {
    expect(resolveGrade(undefined)).toEqual(NEUTRAL_GRADE);
    expect(resolveGrade({ exposure: 9, contrast: "x", saturation: -9, warmth: Number.NaN, vignette: 4 })).toEqual({
      look: "custom", exposure: 1, contrast: 0, saturation: -1, warmth: 0, vignette: 1,
    });
  });
});
