import { describe, expect, it, vi } from "vitest";

import { DEFAULT_GLOBAL_STYLE } from "@/lib/captions/document";
import { DEFAULT_CAPTION_TRANSITION, getCaptionTransitionProgress } from "@/lib/captions/transitions";
import { LEGACY_GOLDEN_SENTENCES } from "@/lib/legacyFonts/goldenSentences";
import { uni2fm } from "@/lib/legacyFonts/converter";
import { LEGACY_FONT_INVENTORY } from "@/lib/fonts/fontInventory";
import {
  captionRevealStates,
  paintFrame,
  prepareCaptionLayout,
  type RenderCaption,
  type RenderStyle,
} from "./canvasRenderer";

function context() {
  return {
    fillRect: vi.fn(), drawImage: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: Array.from(text).length * 10 })),
    fillText: vi.fn(), strokeText: vi.fn(), beginPath: vi.fn(), rect: vi.fn(),
    roundRect: vi.fn(), fill: vi.fn(), save: vi.fn(), restore: vi.fn(),
    translate: vi.fn(), scale: vi.fn(), rotate: vi.fn(),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  } as unknown as CanvasRenderingContext2D;
}

function progress(effect: "typewriter" | "word-by-word", fraction: number) {
  return getCaptionTransitionProgress({
    cueStartMs: 0,
    currentTimeMs: fraction * 600,
    cueDurationMs: 2_000,
    transition: { ...DEFAULT_CAPTION_TRANSITION, effect },
  });
}

function paint(effect: "none" | "typewriter" | "word-by-word" | "compact-emphasis", time: number, text: string, style: RenderStyle = DEFAULT_GLOBAL_STYLE) {
  const target = context();
  const caption: RenderCaption = {
    cueId: "stage3c-reveal",
    s: 0,
    e: 2,
    t: text,
    transition: { ...DEFAULT_CAPTION_TRANSITION, effect },
  };
  const result = paintFrame(target, {} as CanvasImageSource, 720, 1_280, time, [caption], style, 720, 1_280);
  return { target, result };
}

// Drawn pieces keep a ZWJ-joined letter (ක්‍ර) whole, so a reveal never
// shows half of it.
function graphemes(text: string): string[] {
  const pieces: string[] = [];
  for (const { segment } of new Intl.Segmenter("si", { granularity: "grapheme" }).segment(text)) {
    if (pieces.at(-1)?.endsWith("\u200d")) pieces[pieces.length - 1] += segment;
    else pieces.push(segment);
  }
  return pieces;
}

describe("Stage 3C reveal transitions", () => {
  it("reveals only whole grapheme counts over a 100-timestamp sweep without changing layout", () => {
    for (const text of [
      "ක්‍රියාත්මකව",
      "පාර්ලිමේන්තුව",
      "English ක්‍රියාත්මකව mixed",
    ]) {
      const target = context();
      const layout = prepareCaptionLayout(target, text, 720, DEFAULT_GLOBAL_STYLE);
      const signature = layout.lines.map((line) => ({ width: line.width, words: line.words.map((word) => word.text) }));
      let previous = -1;
      for (let index = 0; index <= 100; index += 1) {
        const states = captionRevealStates(layout, progress("typewriter", index / 100).reveal, "unicode", "Noto Sans Sinhala", 0);
        const visible = [...states.values()].reduce((sum, state) =>
          sum + state.clusterCounts.reduce((count, clusters) => count + clusters, 0), 0);
        expect(Number.isInteger(visible)).toBe(true);
        expect(visible).toBeGreaterThanOrEqual(previous);
        expect(layout.lines.map((line) => ({ width: line.width, words: line.words.map((word) => word.text) })))
          .toEqual(signature);
        previous = visible;
      }
      expect(previous).toBe(graphemes(text.replaceAll(" ", "")).length);
    }
  });

  it("reveals words in reading order with fade/rise progress and a fixed full-size background", () => {
    const target = context();
    const layout = prepareCaptionLayout(target, "one two three four", 720, DEFAULT_GLOBAL_STYLE);
    const states = captionRevealStates(layout, progress("word-by-word", 0.375).reveal, "unicode", "Noto Sans Sinhala", 0);
    expect([...states.values()].map((state) => state.opacity)).toEqual([1, 0.875, 0, 0]);
    expect([...states.values()].map((state) => state.riseEm)).toEqual([
      0,
      0.02,
      0.16,
      0.16,
    ]);

    const style = {
      ...DEFAULT_GLOBAL_STYLE,
      background: { ...DEFAULT_GLOBAL_STYLE.background, mode: "box" as const },
    };
    const first = paint("typewriter", 0, "one two", style);
    expect(first.target.rect).toHaveBeenCalled();
    expect(first.target.fillText).not.toHaveBeenCalled();
  });

  it("uses whole-word typewriter units for FM and other legacy fonts", () => {
    const legacyIds = [
      "fm-abhaya",
      LEGACY_FONT_INVENTORY.find((font) => font.category === "legacy-4u")!.id,
      LEGACY_FONT_INVENTORY.find((font) => font.category === "legacy-other")!.id,
    ];
    for (const fontId of legacyIds) {
      const style = {
        ...DEFAULT_GLOBAL_STYLE,
        sinhalaRendering: "fm-abhaya" as const,
        sinhalaFontFamily: fontId,
      };
      const target = context();
      const layout = prepareCaptionLayout(target, "අද අපි", 720, style);
      const halfway = captionRevealStates(layout, progress("typewriter", 0.5).reveal, "fm-abhaya", fontId === "fm-abhaya" ? "FMAbhaya" : LEGACY_FONT_INVENTORY.find((font) => font.id === fontId)!.family, 0);
      expect([...halfway.values()].filter((state) => state.visibleWidth > 0)).toHaveLength(1);
    }
  });

  it("documents why FM typewriter uses words: isolated graphemes do not preserve every whole conversion", () => {
    const samples = [
      ...LEGACY_GOLDEN_SENTENCES.map((sentence) => sentence.unicode),
      "ක්‍රියාත්මකව",
      "පාර්ලිමේන්තුව",
    ];
    const mismatches = samples.filter((text) => {
      const whole = uni2fm(text).runs.map((run) => run.drawingText).join("");
      const isolated = graphemes(text).map((cluster) =>
        uni2fm(cluster).runs.map((run) => run.drawingText).join("")).join("");
      return whole !== isolated;
    });
    expect(mismatches.length).toBeGreaterThan(0);
  });

  it.each(["typewriter", "word-by-word", "compact-emphasis"] as const)(
    "matches no-transition drawing exactly at completion for %s",
    (effect) => {
      const text = "English සහ සිංහල mixed";
      const completed = paint(effect, 0.6, text);
      const none = paint("none", 0.6, text);
      expect(vi.mocked(completed.target.fillText).mock.calls)
        .toEqual(vi.mocked(none.target.fillText).mock.calls);
      expect(vi.mocked(completed.target.strokeText).mock.calls)
        .toEqual(vi.mocked(none.target.strokeText).mock.calls);
      expect(completed.result).toEqual(none.result);
    },
  );

  it("keeps gradient, glow, outline, and active-word highlight on revealed units", () => {
    const target = context();
    const style = {
      ...DEFAULT_GLOBAL_STYLE,
      textFill: { mode: "linear-gradient" as const, stops: ["#ffffff", "#ba8152"] as const, angleDeg: 30 },
      outlineWidthEm: 0.2,
      glow: { color: "#ffffff", blurEm: 0.25, strength: 0.8 },
    };
    paintFrame(target, {} as CanvasImageSource, 720, 1_280, 0.3, [{
      cueId: "stage3c-effects",
      s: 0,
      e: 2,
      t: "active word later",
      transition: { ...DEFAULT_CAPTION_TRANSITION, effect: "word-by-word" },
      highlight: {
        enabled: true,
        activeWordTextColor: "#ba8152",
        activeWordBox: { enabled: true, fillColor: "#ffffff", textColor: "#000000", opacity: 0.8, paddingEm: 0.2, radiusEm: 0.1 },
      },
      words: [
        { text: "active", start: 0, end: 1 },
        { text: "word", start: 1, end: 1.5 },
        { text: "later", start: 1.5, end: 2 },
      ],
    }], style, 720, 1_280);
    expect(target.createLinearGradient).toHaveBeenCalled();
    expect(target.roundRect).toHaveBeenCalled();
    expect(target.strokeText).toHaveBeenCalled();
    expect(target.fillText).toHaveBeenCalled();
  });
});
