import { describe, expect, it, vi } from "vitest";

import {
  BUILTIN_CAPTION_TEMPLATES,
  applyStyleConfiguration,
  createProjectDocument,
  fromTranscriptionResult,
  toRenderCaptions,
} from "@/lib/captions";
import { LEGACY_FONT_INVENTORY } from "@/lib/fonts/fontInventory";
import { clearCaptionLayoutCacheForTests, paintFrame } from "./canvasRenderer";

function context() {
  let fill: unknown = "";
  const fills: unknown[] = [];
  const trace: unknown[] = [];
  const target = {
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: Array.from(text).length * 10 })),
    fillText: vi.fn((...args: unknown[]) => trace.push({ args, font: target.font,
      fill: typeof fill === "string" ? fill : structuredClone((fill as { stops: unknown[] }).stops) })),
    strokeText: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    roundRect: vi.fn(),
    fill: vi.fn(),
    clip: vi.fn(),
    createLinearGradient: vi.fn(() => {
      const stops: unknown[] = [];
      return { stops, addColorStop: (offset: number, color: string) => stops.push([offset, color]) };
    }),
    save: vi.fn(() => fills.push(fill)),
    restore: vi.fn(() => { fill = fills.pop() ?? ""; }),
    translate: vi.fn(),
    scale: vi.fn(),
    font: "",
    trace,
  };
  Object.defineProperty(target, "fillStyle", { get: () => fill, set: (next) => { fill = next; } });
  return target as unknown as CanvasRenderingContext2D & { trace: unknown[] };
}

function render(
  templateIndex: number,
  text: string,
  time: number,
  dimensions: readonly [number, number],
  fontId?: string,
) {
  clearCaptionLayoutCacheForTests();
  let sequence = 0;
  const cues = fromTranscriptionResult([{ s: 0, e: 3, t: text }], () => `template-${++sequence}`);
  const document = applyStyleConfiguration(
    createProjectDocument({ cues }),
    BUILTIN_CAPTION_TEMPLATES[templateIndex],
  );
  const target = context();
  if (fontId) {
    document.globalStyle = { ...document.globalStyle, sinhalaRendering: "fm-abhaya", sinhalaFontFamily: fontId };
  }
  const captions = toRenderCaptions(document);
  const result = paintFrame(
    target,
    {} as CanvasImageSource,
    dimensions[0],
    dimensions[1],
    time,
    captions,
    { ...document.globalStyle, placement: document.position },
    dimensions[0],
    dimensions[1],
  );
  return { target, result, captions };
}

describe("CaptionDeck template preview/export parity", () => {
  const samples = [
    "සිංහල අකුරු",
    "English caption words",
    "අද skincare routine එක",
  ];

  it.each(BUILTIN_CAPTION_TEMPLATES.map((template, index) => [template.name, index] as const))(
    "keeps %s identical at three ratios for Sinhala, English and mixed text at three times",
    (_name, index) => {
      for (const dimensions of [[1_080, 1_920], [1_080, 1_080], [1_920, 1_080]] as const) {
        for (const text of samples) {
          for (const time of [0.1, 1.2, 2.4]) {
            const preview = render(index, text, time, dimensions);
            const exported = render(index, text, time, dimensions);
          expect(vi.mocked(exported.target.fillText).mock.calls)
            .toEqual(vi.mocked(preview.target.fillText).mock.calls);
          expect(vi.mocked(exported.target.strokeText).mock.calls)
            .toEqual(vi.mocked(preview.target.strokeText).mock.calls);
          expect(vi.mocked(exported.target.roundRect).mock.calls)
            .toEqual(vi.mocked(preview.target.roundRect).mock.calls);
          expect(vi.mocked(exported.target.translate).mock.calls)
            .toEqual(vi.mocked(preview.target.translate).mock.calls);
          expect(vi.mocked(exported.target.scale).mock.calls)
            .toEqual(vi.mocked(preview.target.scale).mock.calls);
            expect(exported.target.trace).toEqual(preview.target.trace);
            expect(exported.result).toEqual(preview.result);
          }
        }
      }
    },
  );

  it.each([30, 31])("renders sweep template %s at three progress points with Unicode/FM/4u parity", (index) => {
    const fourU = LEGACY_FONT_INVENTORY.find((font) => font.category === "legacy-4u")!.id;
    for (const dimensions of [[1_080, 1_920], [1_080, 1_080], [1_920, 1_080]] as const) {
      for (const text of samples) for (const font of [undefined, "fm-abhaya", fourU]) {
        const traces = [0.25, 1.5, 2.75].map((time) => {
          const preview = render(index, text, time, dimensions, font);
          const exported = render(index, text, time, dimensions, font);
          expect(preview.target.trace).toEqual(exported.target.trace);
          expect(vi.mocked(preview.target.clip).mock.calls).toEqual(vi.mocked(exported.target.clip).mock.calls);
          return preview.target.trace;
        });
        expect(traces[0]).not.toEqual(traces[2]);
        if (font && /[\u0D80-\u0DFF]/u.test(text)) {
          const family = LEGACY_FONT_INVENTORY.find((entry) => entry.id === font)!.family;
          expect(traces.flat().some((draw) => (draw as { font: string }).font.includes(family))).toBe(true);
        }
      }
    }
  });

  it.each([30, 31])("keeps template %s FM Abhaya words atomic at the 0.5 threshold", (index) => {
    const swept = BUILTIN_CAPTION_TEMPLATES[index].highlight.sweptColor;
    const word = render(index, "ක්‍රියාත්මක parliament", 0, [1_080, 1_920], "fm-abhaya").captions[0].words![0];
    const halfway = (word.start + word.end) / 2;
    const before = render(index, "ක්‍රියාත්මක parliament", halfway - 0.001, [1_080, 1_920], "fm-abhaya");
    const after = render(index, "ක්‍රියාත්මක parliament", halfway, [1_080, 1_920], "fm-abhaya");
    const hasSweptFill = (trace: unknown[]) => trace.some((draw) => {
      const fill = (draw as { fill: unknown }).fill;
      return fill === swept || (Array.isArray(fill) && fill.some((stop) => Array.isArray(stop) && stop[1] === swept));
    });
    expect(hasSweptFill(before.target.trace)).toBe(false);
    expect(hasSweptFill(after.target.trace)).toBe(true);
    expect(before.target.clip).not.toHaveBeenCalled();
    expect(after.target.clip).toHaveBeenCalledTimes(1);
  });
});
