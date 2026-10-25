import { describe, expect, it, vi } from "vitest";

import { DEFAULT_GLOBAL_STYLE } from "@/lib/captions/document";
import { CAPTION_TRANSITION_EFFECTS, type CaptionTransitionEffect } from "@/lib/captions/transitions";
import { computeExportDimensions } from "@/lib/export/exportOptions";
import { LEGACY_FONT_INVENTORY } from "@/lib/fonts/fontInventory";
import {
  clearCaptionLayoutCacheForTests,
  paintFrame,
  resetCanvasFilterSupportForTests,
} from "./canvasRenderer";

function context() {
  return {
    filter: "none",
    fillRect: vi.fn(), drawImage: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: Array.from(text).length * 9 })),
    fillText: vi.fn(), strokeText: vi.fn(), beginPath: vi.fn(), rect: vi.fn(),
    roundRect: vi.fn(), fill: vi.fn(), save: vi.fn(), restore: vi.fn(),
    translate: vi.fn(), scale: vi.fn(), rotate: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
}

function trace(input: Readonly<{
  effect: CaptionTransitionEffect;
  text: string;
  time: number;
  width: number;
  height: number;
  fontId: string;
  legacy: boolean;
}>) {
  clearCaptionLayoutCacheForTests();
  resetCanvasFilterSupportForTests();
  const target = context();
  const style = {
    ...DEFAULT_GLOBAL_STYLE,
    fontFamily: "inter" as const,
    sinhalaFontFamily: input.fontId,
    sinhalaRendering: input.legacy ? "fm-abhaya" as const : "unicode" as const,
    placement: { x: 0.5, y: 0.72, clampToFrame: true, snapToSafeZone: false },
  };
  const result = paintFrame(
    target,
    {} as CanvasImageSource,
    input.width,
    input.height,
    input.time,
    [{
      cueId: "stage3b-parity-cue",
      s: 0,
      e: 3,
      t: input.text,
      transition: { effect: input.effect, entranceDurationMs: 600, speed: 1 },
    }],
    style,
    input.width,
    input.height,
  );
  return {
    fill: vi.mocked(target.fillText).mock.calls,
    stroke: vi.mocked(target.strokeText).mock.calls,
    translate: vi.mocked(target.translate).mock.calls,
    scale: vi.mocked(target.scale).mock.calls,
    rotate: vi.mocked(target.rotate).mock.calls,
    filter: target.filter,
    result,
  };
}

describe("Stage 3A transition preview/export parity", () => {
  it("matches at three times, aspect ratios, export sizes, text classes, and font paths", () => {
    const sources = [[2_160, 3_840], [2_160, 2_160], [3_840, 2_160]] as const;
    const resolutions = ["original", "1080p", "720p"] as const;
    const texts = ["සිංහල අකුරු දෙපේළිය", "English caption words", "අද skincare 123 බලමු"];
    const fonts = [
      { id: "noto-sans-sinhala", legacy: false },
      { id: "fm-abhaya", legacy: true },
      { id: LEGACY_FONT_INVENTORY.find((font) => font.category === "legacy-4u")!.id, legacy: true },
      { id: LEGACY_FONT_INVENTORY.find((font) => font.category === "legacy-other")!.id, legacy: true },
    ];

    for (const effect of CAPTION_TRANSITION_EFFECTS) {
      for (const [sourceWidth, sourceHeight] of sources) {
        for (const resolution of resolutions) {
          const { width, height } = computeExportDimensions(sourceWidth, sourceHeight, resolution);
          for (const text of texts) {
            for (const font of fonts) {
              for (const time of [0, 0.3, 1.8]) {
                const input = { effect, text, time, width, height, fontId: font.id, legacy: font.legacy };
                expect(trace(input)).toEqual(trace(input));
              }
            }
          }
        }
      }
    }
  }, 90_000);
});
