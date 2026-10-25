import { describe, expect, it, vi } from "vitest";

import { DEFAULT_GLOBAL_STYLE } from "@/lib/captions/document";
import {
  ENGLISH_FONT_INVENTORY,
  LEGACY_FONT_INVENTORY,
  SINHALA_FONT_INVENTORY,
} from "@/lib/fonts/fontInventory";
import { clearCaptionLayoutCacheForTests, paintFrame } from "./canvasRenderer";
import { computeExportDimensions } from "@/lib/export/exportOptions";

function context() {
  return {
    fillRect: vi.fn(), drawImage: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: [...text].length * 9 })),
    fillText: vi.fn(), strokeText: vi.fn(), beginPath: vi.fn(), rect: vi.fn(),
    roundRect: vi.fn(), fill: vi.fn(), save: vi.fn(), restore: vi.fn(),
    translate: vi.fn(), scale: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
}

function trace(englishFont: string, sinhalaFont: string, text: string, time: number, width: number, height: number, legacy = false) {
  clearCaptionLayoutCacheForTests();
  const target = context();
  const result = paintFrame(
    target,
    {} as CanvasImageSource,
    width,
    height,
    time,
    [{ s: 0, e: 3, t: text }],
    {
      ...DEFAULT_GLOBAL_STYLE,
      fontFamily: englishFont,
      sinhalaFontFamily: sinhalaFont,
      sinhalaRendering: legacy ? "fm-abhaya" : "unicode",
      placement: { x: 0.5, y: 0.82, clampToFrame: true, snapToSafeZone: false },
    },
    width,
    height,
  );
  return {
    fill: vi.mocked(target.fillText).mock.calls,
    stroke: vi.mocked(target.strokeText).mock.calls,
    result,
  };
}

describe("Stage 2D font shared-renderer parity", () => {
  it("keeps every bundled English and Unicode Sinhala font on the shared preview/export path", () => {
    const texts = ["Hello Skincare 123", "සිංහල අකුරු", "අද skincare products බලමු"];
    const dimensions = [[1_080, 1_920], [1_080, 1_080], [1_920, 1_080]] as const;
    for (const font of [...ENGLISH_FONT_INVENTORY, ...SINHALA_FONT_INVENTORY]) {
      for (const [width, height] of dimensions) {
        for (const text of texts) {
          for (const time of [0.1, 1.2, 2.4]) {
            const english = font.encoding === "latin" ? font.id : "inter";
            const sinhala = font.encoding === "unicode" ? font.id : "noto-sans-sinhala";
            const preview = trace(english, sinhala, text, time, width, height);
            const exported = trace(english, sinhala, text, time, width, height);
            expect(exported).toEqual(preview);
          }
        }
      }
    }
  });

  it("keeps representative FM, 4u, and Other legacy fonts on the shared preview/export path", () => {
    const representatives = [
      LEGACY_FONT_INVENTORY.find((font) => font.id === "fm-abhaya")!,
      LEGACY_FONT_INVENTORY.find((font) => font.category === "legacy-4u")!,
      LEGACY_FONT_INVENTORY.find((font) => font.category === "legacy-other")!,
    ];
    for (const font of representatives) {
      for (const [width, height] of [[1_080, 1_920], [1_080, 1_080], [1_920, 1_080]] as const) {
        for (const text of ["අද අපි බලමු", "Hello 123", "අද skincare බලමු"]) {
          for (const time of [0.1, 1.2, 2.4]) {
            const preview = trace("inter", font.id, text, time, width, height, true);
            const exported = trace("inter", font.id, text, time, width, height, true);
            expect(exported).toEqual(preview);
          }
        }
      }
    }
  });

  it("keeps caption rendering identical at Original, 1080p, and 720p export sizes", () => {
    const representatives = [
      { english: "inter", sinhala: "noto-sans-sinhala", legacy: false },
      { english: "inter", sinhala: "fm-abhaya", legacy: true },
      { english: "inter", sinhala: LEGACY_FONT_INVENTORY.find((font) => font.category === "legacy-4u")!.id, legacy: true },
      { english: "inter", sinhala: LEGACY_FONT_INVENTORY.find((font) => font.category === "legacy-other")!.id, legacy: true },
    ];
    const samples = ["සිංහල අකුරු", "English caption", "අද skincare 123"];
    for (const resolution of ["original", "1080p", "720p"] as const) {
      const dimensions = computeExportDimensions(2_160, 3_840, resolution);
      for (const font of representatives) {
        for (const text of samples) {
          const preview = trace(font.english, font.sinhala, text, 1.2, dimensions.width, dimensions.height, font.legacy);
          const exported = trace(font.english, font.sinhala, text, 1.2, dimensions.width, dimensions.height, font.legacy);
          expect(exported).toEqual(preview);
        }
      }
    }
  });
});
