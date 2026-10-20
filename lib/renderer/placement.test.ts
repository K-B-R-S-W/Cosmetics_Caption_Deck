import { describe, expect, it } from "vitest";

import {
  PROPOSED_SAFE_ZONE_1_1,
  PROPOSED_SAFE_ZONE_16_9,
  SAFE_ZONE_9_16,
  classifyOutputRatio,
  getSafeZone,
  placeCaptionBox,
} from "./placement";

const baseMetrics = {
  contentWidth: 200,
  contentHeight: 80,
  backgroundPaddingX: 0,
  backgroundPaddingY: 0,
  outlineWidth: 0,
  shadowBlur: 0,
  shadowOffsetX: 0,
  shadowOffsetY: 0,
};

describe("caption placement", () => {
  it.each([
    [1_080, 1_920, "9:16"],
    [1_080, 1_080, "1:1"],
    [1_920, 1_080, "16:9"],
  ] as const)("classifies %sx%s as %s", (width, height, ratio) => {
    expect(classifyOutputRatio(width, height)).toBe(ratio);
  });

  it("keeps the existing 9:16 safe zone and labels new ratios proposed", () => {
    expect(getSafeZone(1_080, 1_920)).toBe(SAFE_ZONE_9_16);
    expect(SAFE_ZONE_9_16.rect).toEqual({
      left: 0.04, top: 0.08, right: 0.86, bottom: 0.78,
    });
    expect(PROPOSED_SAFE_ZONE_1_1.approval).toBe("proposed");
    expect(PROPOSED_SAFE_ZONE_16_9.approval).toBe("proposed");
  });

  it.each([
    ["plain text", baseMetrics],
    ["outline and background", {
      ...baseMetrics,
      backgroundPaddingX: 20,
      backgroundPaddingY: 10,
      outlineWidth: 12,
    }],
    ["shadow", {
      ...baseMetrics,
      shadowBlur: 18,
      shadowOffsetX: 10,
      shadowOffsetY: 8,
    }],
  ])("clamps the complete %s box", (_label, metrics) => {
    const result = placeCaptionBox(1_000, 1_000, {
      ...metrics,
    }, { x: 0, y: 0, clampToFrame: true, snapToSafeZone: false });

    expect(result.bounds.left).toBe(0);
    expect(result.bounds.top).toBe(0);
    expect(result.snapped).toBe(false);
  });

  it("permits the complete box outside the frame when clamp is disabled", () => {
    const result = placeCaptionBox(1_000, 1_000, baseMetrics, {
      x: 0,
      y: 0,
      clampToFrame: false,
      snapToSafeZone: false,
    });
    expect(result.bounds.left).toBe(-100);
    expect(result.bounds.top).toBe(-40);
  });

  it("snaps a nearby caption edge to the ratio-safe boundary", () => {
    const result = placeCaptionBox(1_000, 1_000, baseMetrics, {
      x: 0.185,
      y: 0.5,
      clampToFrame: true,
      snapToSafeZone: true,
    });
    expect(result.centerX).toBe(180);
    expect(result.bounds.left).toBe(80);
    expect(result.snapped).toBe(true);
  });

  it.each([
    [1_080, 1_920],
    [1_080, 1_080],
    [1_920, 1_080],
  ])("warns without silently moving a box outside the %sx%s safe zone", (width, height) => {
    const result = placeCaptionBox(width, height, baseMetrics, {
      x: 0.99,
      y: 0.99,
      clampToFrame: false,
      snapToSafeZone: false,
    });
    expect(result.centerX).toBe(width * 0.99);
    expect(result.centerY).toBe(height * 0.99);
    expect(result.outsideSafeZone).toBe(true);
  });
});
