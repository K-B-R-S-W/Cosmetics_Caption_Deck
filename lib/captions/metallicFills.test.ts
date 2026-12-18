import { describe, expect, it } from "vitest";
import { DEFAULT_GLOBAL_STYLE } from "./document";
import { METALLIC_FILLS, activeMetallicFill } from "./metallicFills";

describe("metallic fills", () => {
  it("are valid gradients the renderer can draw (2 or 3 stops, 6 digit hex)", () => {
    for (const { fill } of METALLIC_FILLS) {
      expect(fill.mode).toBe("linear-gradient");
      expect([2, 3]).toContain(fill.stops.length);
      for (const stop of fill.stops) expect(stop).toMatch(/^#[0-9A-F]{6}$/i);
      expect(fill.angleDeg).toBeGreaterThanOrEqual(0);
      expect(fill.angleDeg).toBeLessThanOrEqual(360);
    }
  });
  it("tells which one is active and nothing for custom fills", () => {
    for (const preset of METALLIC_FILLS) expect(activeMetallicFill(preset.fill)).toBe(preset.id);
    expect(activeMetallicFill(DEFAULT_GLOBAL_STYLE.textFill)).toBeNull();
    const gold = METALLIC_FILLS[0].fill;
    expect(activeMetallicFill({ ...gold, angleDeg: 45 })).toBeNull();
    expect(activeMetallicFill({ ...gold, stops: gold.stops.map((s) => s.toLowerCase()) as unknown as typeof gold.stops })).toBe("gold");
  });
});
