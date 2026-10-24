import { describe, expect, it, vi } from "vitest";
import { uni2fm } from "@/lib/legacyFonts/converter";
import { afterEach } from "vitest";
import {
  clearCaptionLayoutCacheForTests,
  invalidateCaptionLayoutCacheForFontReadiness,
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

function fontAwareContext(fontsLoaded: { value: boolean }) {
  const target = context() as CanvasRenderingContext2D & { font: string };
  target.font = "";
  target.measureText = vi.fn((text: string) => {
    const size = Number(/(\d+)px/u.exec(target.font)?.[1] ?? 100);
    const ready = document.fonts.check(target.font);
    if (target.font.includes("FMAbhaya")) {
      const emWidths: Record<string, number> = ready
        ? { wms: 1.2, "n,uq": 1.93, "fyd|u": 2.73, " ": 0.37 }
        : { wms: 2.06, "n,uq": 1.95, "fyd|u": 2.15, " ": 0.32 };
      return { width: (emWidths[text] ?? text.length * 0.65) * size } as TextMetrics;
    }
    return { width: text.length * size * 0.55 } as TextMetrics;
  });
  return target;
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
  afterEach(() => {
    vi.unstubAllGlobals();
    clearCaptionLayoutCacheForTests();
  });

  it("recomputes fallback-measured FM layout once the canvas fonts become ready", () => {
    const fontsLoaded = { value: false };
    const check = vi.fn(() => fontsLoaded.value);
    vi.stubGlobal("document", { fonts: { check } });
    const target = fontAwareContext(fontsLoaded);
    clearCaptionLayoutCacheForTests();

    const fallbackLayout = prepareCaptionLayout(
      target,
      "අද අපි බලමු හොඳම skincare products",
      1_000,
      { ...fmStyle, fontSize: 0.1 },
    );
    const fallbackWidth = fallbackLayout.lines[0].words.find((word) => word.text === "අපි")?.width;
    expect(fallbackWidth).toBeCloseTo(206);

    fontsLoaded.value = true;
    const loadedLayout = prepareCaptionLayout(
      target,
      "අද අපි බලමු හොඳම skincare products",
      1_000,
      { ...fmStyle, fontSize: 0.1 },
    );
    expect(loadedLayout).not.toBe(fallbackLayout);
    expect(loadedLayout.lines[0].words.find((word) => word.text === "අපි")?.width)
      .toBeCloseTo(120);
    expect(check).toHaveBeenCalledWith('400 100px "FMAbhaya"');
    expect(check).toHaveBeenCalledWith('700 100px "Inter"');
  });

  it("does not cache an FM layout before its measured font strings are ready", () => {
    const fontsLoaded = { value: false };
    vi.stubGlobal("document", { fonts: { check: vi.fn(() => false) } });
    const target = fontAwareContext(fontsLoaded);
    const first = prepareCaptionLayout(target, "අද අපි", 1_000, {
      ...fmStyle,
      fontSize: 0.1,
    });
    const firstMeasurementCount = vi.mocked(target.measureText).mock.calls.length;
    const second = prepareCaptionLayout(target, "අද අපි", 1_000, {
      ...fmStyle,
      fontSize: 0.1,
    });

    expect(second).not.toBe(first);
    expect(vi.mocked(target.measureText).mock.calls.length).toBeGreaterThan(firstMeasurementCount);
  });

  it("recomputes a ready FM layout after the font-readiness epoch advances", () => {
    const fontsLoaded = { value: true };
    vi.stubGlobal("document", { fonts: { check: vi.fn(() => true) } });
    const target = fontAwareContext(fontsLoaded);
    const first = prepareCaptionLayout(target, "අද අපි", 1_000, {
      ...fmStyle,
      fontSize: 0.1,
    });
    const measurementCount = vi.mocked(target.measureText).mock.calls.length;
    const cached = prepareCaptionLayout(target, "අද අපි", 1_000, {
      ...fmStyle,
      fontSize: 0.1,
    });
    expect(cached).toBe(first);
    expect(vi.mocked(target.measureText)).toHaveBeenCalledTimes(measurementCount);

    invalidateCaptionLayoutCacheForFontReadiness();
    const refreshed = prepareCaptionLayout(target, "අද අපි", 1_000, {
      ...fmStyle,
      fontSize: 0.1,
    });
    expect(refreshed).not.toBe(first);
    expect(vi.mocked(target.measureText).mock.calls.length).toBeGreaterThan(measurementCount);
  });

  it("does not cache Unicode layout while a selected browser font is unavailable", () => {
    vi.stubGlobal("document", { fonts: { check: vi.fn(() => false) } });
    const target = context();
    const unicodeStyle = { ...fmStyle, sinhalaRendering: "unicode" as const };
    const first = prepareCaptionLayout(target, "සිංහල English", 1_000, unicodeStyle);
    const measurementCount = vi.mocked(target.measureText).mock.calls.length;
    const second = prepareCaptionLayout(target, "සිංහල English", 1_000, unicodeStyle);
    expect(second).not.toBe(first);
    expect(vi.mocked(target.measureText).mock.calls.length).toBeGreaterThan(measurementCount);
  });

  it("lays out the reviewed mixed FM sample without wide gaps or overlap", () => {
    const fontsLoaded = { value: true };
    vi.stubGlobal("document", { fonts: { check: vi.fn(() => true) } });
    const target = fontAwareContext(fontsLoaded);
    const sample = "අද අපි බලමු හොඳම skincare products";
    const sampleStyle = { ...fmStyle, fontSize: 1 / 30 };

    paintFrame(
      target,
      {} as CanvasImageSource,
      3_000,
      1_000,
      1,
      [{ s: 0, e: 3, t: sample, style: sampleStyle }],
      sampleStyle,
      3_000,
      1_000,
    );
    const calls = vi.mocked(target.fillText).mock.calls;
    const api = calls.find((call) => call[0] === "wms");
    const balamu = calls.find((call) => call[0] === "n,uq");
    const hondamaIndex = calls.findIndex((call) => call[0] === "fyd|u");
    const hondama = calls[hondamaIndex];
    const skincare = calls.slice(hondamaIndex + 1).find((call) => call[0] === "s");

    expect(api).toBeDefined();
    expect(balamu).toBeDefined();
    expect(hondama).toBeDefined();
    expect(skincare).toBeDefined();
    expect(Number(balamu![1]) - (Number(api![1]) + 120)).toBeCloseTo(37);
    expect(Number(skincare![1]) - (Number(hondama![1]) + 273)).toBeCloseTo(37);
    expect(Number(api![1]) + 120).toBeLessThanOrEqual(Number(balamu![1]));
    expect(Number(hondama![1]) + 273).toBeLessThanOrEqual(Number(skincare![1]));
  });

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
