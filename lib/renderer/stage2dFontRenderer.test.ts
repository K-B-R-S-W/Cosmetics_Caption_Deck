import { describe, expect, it, vi } from "vitest";

import { DEFAULT_GLOBAL_STYLE } from "@/lib/captions/document";
import { ENGLISH_FONT_INVENTORY, SINHALA_FONT_INVENTORY } from "@/lib/fonts/fontInventory";
import { clearCaptionLayoutCacheForTests, paintFrame } from "./canvasRenderer";

function context() {
  return {
    fillRect: vi.fn(), drawImage: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: [...text].length * 9 })),
    fillText: vi.fn(), strokeText: vi.fn(), beginPath: vi.fn(), rect: vi.fn(),
    roundRect: vi.fn(), fill: vi.fn(), save: vi.fn(), restore: vi.fn(),
    translate: vi.fn(), scale: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
}

function trace(englishFont: string, sinhalaFont: string, text: string, time: number, width: number, height: number) {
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
});
