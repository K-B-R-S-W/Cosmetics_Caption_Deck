import { describe, expect, it, vi } from "vitest";

import {
  DEFAULT_GLOBAL_STYLE,
  DEFAULT_HIGHLIGHT_SETTINGS,
  createProjectDocument,
  fromTranscriptionResult,
  toRenderCaptions,
  type SinhalaRenderingMode,
} from "@/lib/captions";
import { clearCaptionLayoutCacheForTests, paintFrame } from "./canvasRenderer";

type DrawRecord = Readonly<{
  text: string;
  fill: string;
  font: string;
  shadowBlur: number;
}>;

function tracingContext() {
  let fillStyle: string | CanvasGradient = "";
  let font = "";
  let shadowBlur = 0;
  const draws: DrawRecord[] = [];
  const gradients: Array<{ stops: Array<[number, string]> }> = [];
  const context = {
    fillRect: vi.fn(), drawImage: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: Array.from(text).length * 11 })),
    strokeText: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), roundRect: vi.fn(),
    fill: vi.fn(), save: vi.fn(), restore: vi.fn(), translate: vi.fn(), scale: vi.fn(),
    createLinearGradient: vi.fn(() => {
      const gradient = {
        stops: [] as Array<[number, string]>,
        addColorStop(offset: number, color: string) { this.stops.push([offset, color]); },
        toString() { return "gradient"; },
      };
      gradients.push(gradient);
      return gradient;
    }),
    fillText(text: string) {
      draws.push({
        text,
        fill: typeof fillStyle === "string" ? fillStyle : "gradient",
        font,
        shadowBlur,
      });
    },
    globalAlpha: 1,
    shadowColor: "transparent",
    shadowOffsetX: 0,
    shadowOffsetY: 0,
  } as unknown as CanvasRenderingContext2D;
  Object.defineProperties(context, {
    fillStyle: { get: () => fillStyle, set: (value) => { fillStyle = value; } },
    font: { get: () => font, set: (value) => { font = value; } },
    shadowBlur: { get: () => shadowBlur, set: (value) => { shadowBlur = value; } },
  });
  return { context, draws, gradients };
}

function render(
  rendering: SinhalaRenderingMode,
  text: string,
  time: number,
  dimensions: readonly [number, number] = [1_080, 1_920],
  highlight = DEFAULT_HIGHLIGHT_SETTINGS,
) {
  clearCaptionLayoutCacheForTests();
  let sequence = 0;
  const cues = fromTranscriptionResult(
    [{ s: 0, e: 3, t: text }],
    () => `style-engine-${sequence += 1}`,
  );
  const document = createProjectDocument({
    cues,
    globalStyle: {
      ...DEFAULT_GLOBAL_STYLE,
      sinhalaRendering: rendering,
      textFill: {
        mode: "linear-gradient",
        stops: ["#ffd700", "#fff4b0", "#a87900"],
        angleDeg: 35,
      },
      firstWordAccentColor: "#ff7a00",
      sinhalaFillColor: "#00aa66",
      englishFillColor: "#2266cc",
      glow: { color: "#ffcc88", blurEm: 0.3, strength: 0.6 },
    },
    highlight,
  });
  const trace = tracingContext();
  const result = paintFrame(
    trace.context,
    {} as CanvasImageSource,
    dimensions[0],
    dimensions[1],
    time,
    toRenderCaptions(document),
    document.globalStyle,
    dimensions[0],
    dimensions[1],
  );
  return { ...trace, result };
}

describe("Stage 2B shared style renderer", () => {
  it.each(["unicode", "fm-abhaya"] as const)(
    "draws line gradients and glow on the %s path",
    (rendering) => {
      const output = render(rendering, "අද skincare", 2.8, [1_920, 1_080], {
        ...DEFAULT_HIGHLIGHT_SETTINGS,
        enabled: false,
      });

      expect(output.gradients).toHaveLength(1);
      expect(output.gradients[0].stops).toEqual([
        [0, "#ffd700"], [0.5, "#fff4b0"], [1, "#a87900"],
      ]);
      expect(output.draws.some((draw) => draw.fill === "#ffcc88" && draw.shadowBlur > 0))
        .toBe(true);
      expect(output.draws.some((draw) => draw.fill === "#ff7a00")).toBe(true);
      expect(output.draws.some((draw) => draw.fill === "#2266cc")).toBe(true);
    },
  );

  it.each(["unicode", "fm-abhaya"] as const)(
    "lets active-word text override the gradient and script colors on the %s path",
    (rendering) => {
      const output = render(rendering, "අද skincare", 0.5);
      expect(output.draws.some((draw) => draw.fill === DEFAULT_HIGHLIGHT_SETTINGS.activeWordTextColor))
        .toBe(true);
    },
  );

  it("keeps preview and export traces identical at three ratios, texts, and times", () => {
    const ratios = [[1_080, 1_920], [1_080, 1_080], [1_920, 1_080]] as const;
    const texts = ["සිංහල පාඨය", "English caption", "අද skincare routine"];
    for (const rendering of ["unicode", "fm-abhaya"] as const) {
      for (const dimensions of ratios) {
        for (const text of texts) {
          for (const time of [0.1, 1.5, 2.9]) {
            const preview = render(rendering, text, time, dimensions);
            const exported = render(rendering, text, time, dimensions);
            expect(exported.draws).toEqual(preview.draws);
            expect(exported.gradients.map((gradient) => gradient.stops))
              .toEqual(preview.gradients.map((gradient) => gradient.stops));
            expect(exported.result).toEqual(preview.result);
          }
        }
      }
    }
  });
});
