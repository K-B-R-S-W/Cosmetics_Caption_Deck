import { describe, expect, it, vi } from "vitest";

import {
  createProjectDocument,
  fromTranscriptionResult,
  toRenderCaptions,
} from "@/lib/captions";
import {
  clearCaptionLayoutCacheForTests,
  paintFrame,
  selectActiveWordIndex,
  wordSweepProgress,
} from "./canvasRenderer";

const fontCases = [
  { sinhalaRendering: "unicode" as const, sinhalaFontFamily: "noto-sans-sinhala" as const },
  { sinhalaRendering: "fm-abhaya" as const, sinhalaFontFamily: "fm-abhaya" as const },
  { sinhalaRendering: "unicode" as const, sinhalaFontFamily: "legacy-4u-ajantha-c2ffdc02" as const },
  { sinhalaRendering: "unicode" as const, sinhalaFontFamily: "legacy-other-aragalaya-f6bb2945" as const },
];

describe("word timing renderer adapter", () => {
  it.each(fontCases)("feeds mapped words to active-word and sweep for $sinhalaFontFamily", (font) => {
    const cues = fromTranscriptionResult([{ s: 1, e: 2, t: "one two" }], (() => {
      let id = 0;
      return () => `id-${++id}`;
    })());
    const document = createProjectDocument({
      cues,
      globalStyle: { ...createProjectDocument().globalStyle, ...font },
      wordTiming: { offsetMs: 200, speed: 0.8 },
    });
    const original = structuredClone(cues[0].words);
    const words = toRenderCaptions(document)[0].words!;
    expect(words).toEqual([
      { text: "one", start: 1.2, end: 1.825 },
      { text: "two", start: 1.825, end: 2 },
    ]);
    expect(selectActiveWordIndex(words, 1.5)).toBe(0);
    expect(selectActiveWordIndex(words, 1.9)).toBe(1);
    expect(wordSweepProgress(words[0], 1.5125)).toBeCloseTo(0.5);
    expect(cues[0].words).toEqual(original);
  });

  it("keeps preview and export drawing identical across fonts, times, ratios and output sizes", () => {
    const cues = fromTranscriptionResult([{ s: 1, e: 2, t: "සිංහල mixed words" }], (() => {
      let id = 0;
      return () => `parity-${++id}`;
    })());
    cues[0].words = cues[0].words.map((word) => ({ ...word, timingSource: "manual" }));
    const storedManualWords = structuredClone(cues[0].words);
    const sizes = [
      [900, 1_600], [1_080, 1_920], [720, 1_280],
      [1_000, 1_000], [1_080, 1_080], [720, 720],
      [1_600, 900], [1_920, 1_080], [1_280, 720],
    ] as const;
    const context = () => {
      const calls: Array<readonly unknown[]> = [];
      const target = {
        fillRect: vi.fn(), drawImage: vi.fn(),
        measureText: vi.fn((text: string) => ({ width: Array.from(text).length * 10 })),
        fillText: vi.fn((...args: unknown[]) => calls.push(["fillText", ...args])),
        strokeText: vi.fn((...args: unknown[]) => calls.push(["strokeText", ...args])),
        beginPath: vi.fn(), rect: vi.fn(), roundRect: vi.fn(), fill: vi.fn(), clip: vi.fn(),
        save: vi.fn(), restore: vi.fn(), translate: vi.fn(), scale: vi.fn(), rotate: vi.fn(),
        createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
        shadowColor: "transparent", shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
        filter: "none", globalAlpha: 1, fillStyle: "", strokeStyle: "", lineWidth: 0,
        textAlign: "center", textBaseline: "middle", font: "",
      } as unknown as CanvasRenderingContext2D;
      return { target, calls };
    };
    for (const font of fontCases) {
      const document = createProjectDocument({
        cues,
        globalStyle: { ...createProjectDocument().globalStyle, ...font },
        wordTiming: { offsetMs: 200, speed: 0.8 },
        highlight: { ...createProjectDocument().highlight, mode: "sweep" },
      });
      const captions = toRenderCaptions(document);
      for (const [width, height] of sizes) {
        for (const time of [1.25, 1.55, 1.9]) {
          clearCaptionLayoutCacheForTests();
          const preview = context();
          const previewResult = paintFrame(preview.target, {} as CanvasImageSource,
            width, height, time, captions, document.globalStyle, width, height);
          clearCaptionLayoutCacheForTests();
          const exported = context();
          const exportResult = paintFrame(exported.target, {} as CanvasImageSource,
            width, height, time, captions, document.globalStyle, width, height);
          expect(exported.calls).toEqual(preview.calls);
          expect(exportResult.captionPlacement).toEqual(previewResult.captionPlacement);
        }
      }
    }
    expect(cues[0].words).toEqual(storedManualWords);
  });
});
