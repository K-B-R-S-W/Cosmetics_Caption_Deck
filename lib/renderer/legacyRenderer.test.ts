import { describe, expect, it, vi } from "vitest";
import { uni2fm } from "@/lib/legacyFonts/converter";
import {
  clearCaptionLayoutCacheForTests,
  paintFrame,
  prepareCaptionLayout,
  type RenderCaption,
  type RenderStyle,
} from "./canvasRenderer";

const fmStyle: RenderStyle = {
  lay: "over", fs: 0.055, fc: "#ffffff", sc: "#000000", sw: 0.18,
  bold: true, bar: 0.22, pill: false, fontFamily: "inter",
  sinhalaRendering: "fm-abhaya", fontSize: 0.055, fontWeight: 700,
  italic: false, letterSpacingEm: 0, lineHeight: 1.35, alignment: "center",
  fillColor: "#ffffff", outlineColor: "#000000", outlineWidthEm: 0.18,
  shadowColor: "#000000", shadowBlurEm: 0.15, shadowOffsetXEm: 0,
  shadowOffsetYEm: 0, maxLineWidth: 0.9,
  background: { mode: "none", color: "#000000", opacity: 0.65, paddingEm: 0.45, radiusEm: 0.25 },
};

function context() {
  return {
    fillRect: vi.fn(), drawImage: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: [...text].length * 10 })),
    fillText: vi.fn(), strokeText: vi.fn(), beginPath: vi.fn(), rect: vi.fn(),
    roundRect: vi.fn(), fill: vi.fn(), save: vi.fn(), restore: vi.fn(),
    translate: vi.fn(), scale: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
}

const PROTOTYPE_INTEGRATION_SAMPLES = [
  "විශේෂ පුවත්: ශ්‍රී ලංකාවේ නව ආර්ථික සැලැස්ම එළිදක්වයි",
  "ක්‍රීඩා පුවත්: Sri Lanka ක්‍රිකට් පිල ප්‍රබල ජයක් ලබයි",
  "පාර්ලිමේන්තුව හෙට රැස්වෙයි - Budget 2026 සාකච්ඡා",
  "නව Digital තාක්ෂණය භාවිතයෙන් අධ්‍යාපනය සබල කිරීම",
  "සෞඛ්‍ය ක්ෂේත්‍රයේ නව උන්නතිය සඳහා COVID-19 පාඩම්",
  "පරිසර සංරක්ෂණය: Rainforest සුරැකීමේ වැඩසටහන",
  "විද්‍යා සහ Math ප්‍රදර්ශනය 2026: සිසුන්ගේ නිර්මාණ",
  "ඓතිහාසික ඥාන පද්ධතිය සහ ශ්‍රී ලාංකීය සංස්කෘතිය",
  "කොළඹ Stock Exchange හි ඡන්ද විමසීම සහ නව කොටස්",
  "කෘෂිකාර්මික AI තාක්ෂණයෙන් ග්‍රාමීය ජනතාවට සහන",
  "ක ඛ ග ඝ ච ඡ ජ ඣ ට ඨ ඩ ඪ ණ ත ථ ද ධ න",
  "අ ආ ඇ ඈ ඉ ඊ උ එ ඒ ඓ ඔ ඕ",
  "කා කැ කෑ කි කී කු කූ කෘ කෙ කේ කො කෝ කෛ කෞ ක් කං කඃ",
  "ක්‍ර ක්‍ය ශ්‍රී ප්‍ර ත්‍ර ද්‍ය ර්ම ර්ථ ක්ෂ ඥා ත්ත ද්ධ ම්භ",
  "රු රූ තු තූ ගු ඩි ඩී ඨි ණි ළු හු",
] as const;

describe("FMAbhaya shared renderer", () => {
  it.each(PROTOTYPE_INTEGRATION_SAMPLES)(
    "prepares prototype sample %s without putting FM text in the caption",
    (unicode) => {
      const layout = prepareCaptionLayout(context(), unicode, 1_920, fmStyle);
      const expected = uni2fm(unicode).runs.map((run) => run.drawingText).join("");
      expect(layout.lines.flatMap((line) => line.runs).map((run) => run.text).join(" ")
        .replaceAll(" ", "")).toBe(expected.replaceAll(" ", ""));
      expect(unicode).toBe(PROTOTYPE_INTEGRATION_SAMPLES.find((sample) => sample === unicode));
    },
  );

  it("keeps FM overlay sequences atomic and Latin, digits, and punctuation in Inter", () => {
    const layout = prepareCaptionLayout(context(), "ක්‍ර A1, ශ්‍රී", 1_000, fmStyle);
    const runs = layout.lines.flatMap((line) => line.words.flatMap((word) => word.runs));
    expect(runs.some((run) => run.family === "Inter" && run.text.includes("A1,"))).toBe(true);
    expect(runs.filter((run) => run.family === "FMAbhaya").every((run) => run.clusters.length === 1))
      .toBe(true);
  });

  it("uses identical shared draw operations for preview and export times", () => {
    const caption: RenderCaption = {
      s: 0, e: 3, t: "සිංහල mixed 123",
      style: fmStyle,
      words: [
        { text: "සිංහල", start: 0, end: 1 },
        { text: "mixed", start: 1, end: 2 },
        { text: "123", start: 2, end: 3 },
      ],
      highlight: {
        enabled: true,
        activeWordTextColor: "#ffffff",
        activeWordBox: { enabled: true, fillColor: "#000000", textColor: "#ffffff", opacity: 1, paddingEm: 0.2, radiusEm: 0.2 },
      },
    };
    for (const time of [0.5, 1.5, 2.5]) {
      const preview = context();
      const exported = context();
      paintFrame(preview, {} as CanvasImageSource, 720, 1_280, time, [caption], fmStyle, 720, 1_280);
      paintFrame(exported, {} as CanvasImageSource, 720, 1_280, time, [caption], fmStyle, 720, 1_280);
      expect(vi.mocked(exported.fillText).mock.calls).toEqual(vi.mocked(preview.fillText).mock.calls);
    }
  });

  it("keeps cached preparation responsive across 300 cues", () => {
    clearCaptionLayoutCacheForTests();
    const target = context();
    const captions = Array.from({ length: 300 }, (_, index): RenderCaption => ({
      s: index,
      e: index + 1,
      t: `සිංහල caption ${index}`,
      style: fmStyle,
    }));
    const started = performance.now();
    paintFrame(
      target,
      {} as CanvasImageSource,
      1_080,
      1_920,
      150.5,
      captions,
      fmStyle,
      1_080,
      1_920,
    );
    expect(performance.now() - started).toBeLessThan(500);
    expect(vi.mocked(target.fillText)).toHaveBeenCalled();
  });
});
