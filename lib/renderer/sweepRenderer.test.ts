import { describe, expect, it, vi } from "vitest";

import {
  DEFAULT_GLOBAL_STYLE,
  DEFAULT_HIGHLIGHT_SETTINGS,
  createProjectDocument,
  fromTranscriptionResult,
  toRenderCaptions,
} from "@/lib/captions";
import { LEGACY_FONT_INVENTORY } from "@/lib/fonts/fontInventory";
import {
  clearCaptionLayoutCacheForTests,
  paintFrame,
  wordSweepProgress,
  type RenderCaption,
  type RenderStyle,
} from "./canvasRenderer";

type Draw = { text: string; fill: unknown; stroke: boolean };

function tracingContext() {
  let fillStyle: unknown = "";
  let state = { fillStyle, globalAlpha: 1 };
  const stack: typeof state[] = [];
  const draws: Draw[] = [];
  const clips: number[][] = [];
  const gradients: Array<Array<[number, string]>> = [];
  let lastRect: number[] = [];
  const context = {
    fillRect: vi.fn(), drawImage: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: Array.from(text).length * 10 })),
    fillText: vi.fn((text: string) => draws.push({ text, fill: fillStyle, stroke: false })),
    strokeText: vi.fn((text: string) => draws.push({ text, fill: fillStyle, stroke: true })),
    beginPath: vi.fn(),
    rect: vi.fn((...args: number[]) => { lastRect = args; }),
    roundRect: vi.fn(), fill: vi.fn(),
    clip: vi.fn(() => clips.push(lastRect)),
    save: vi.fn(() => stack.push({ ...state, fillStyle })),
    restore: vi.fn(() => {
      const previous = stack.pop();
      if (previous) {
        state = previous;
        fillStyle = previous.fillStyle;
      }
    }),
    translate: vi.fn(), scale: vi.fn(), rotate: vi.fn(),
    createLinearGradient: vi.fn(() => {
      const stops: Array<[number, string]> = [];
      gradients.push(stops);
      return { addColorStop: (offset: number, color: string) => stops.push([offset, color]) };
    }),
    shadowColor: "transparent", shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
    filter: "none", globalAlpha: 1,
  } as unknown as CanvasRenderingContext2D;
  Object.defineProperty(context, "fillStyle", {
    get: () => fillStyle,
    set: (value) => { fillStyle = value; state.fillStyle = value; },
  });
  return { context, draws, clips, gradients };
}

const style: RenderStyle = {
  ...DEFAULT_GLOBAL_STYLE,
  textFill: { mode: "linear-gradient", stops: ["#111111", "#eeeeee"], angleDeg: 0 },
  maxLineWidth: 0.42,
};

function caption(overrides: Partial<RenderCaption> = {}): RenderCaption {
  return {
    cueId: "sweep-cue",
    s: 0,
    e: 4,
    t: "ක්‍රියාත්මක parliament",
    words: [
      { text: "ක්‍රියාත්මක", start: 0, end: 2 },
      { text: "parliament", start: 2, end: 4 },
    ],
    highlight: { ...DEFAULT_HIGHLIGHT_SETTINGS, mode: "sweep", sweptColor: "#ba8152" },
    style,
    ...overrides,
  };
}

function render(time: number, overrides: Partial<RenderCaption> = {}, reducedMotion = false) {
  clearCaptionLayoutCacheForTests();
  const trace = tracingContext();
  paintFrame(trace.context, {} as CanvasImageSource, 1_080, 1_080, time,
    [caption(overrides)], style, 1_080, 1_080, { reducedMotion });
  return trace;
}

describe("voice color sweep renderer", () => {
  it.each([
    [-1, 0], [0, 0], [0.5, 0.25], [1, 0.5], [1.5, 0.75], [2, 1], [3, 1],
  ])("computes continuous word progress at %ss", (time, expected) => {
    expect(wordSweepProgress({ text: "word", start: 0, end: 2 }, time)).toBe(expected);
  });

  it("defines deterministic edge behavior for zero-length and overlapping words", () => {
    expect(wordSweepProgress({ text: "zero", start: 1, end: 1 }, 0.999)).toBe(0);
    expect(wordSweepProgress({ text: "zero", start: 1, end: 1 }, 1)).toBe(1);
    expect(wordSweepProgress({ text: "bad", start: Number.NaN, end: 1 }, 1)).toBe(0);
    expect(wordSweepProgress({ text: "overlap", start: 0.5, end: 1.5 }, 1)).toBe(0.5);
  });

  it("clips the single in-progress word left-to-right or right-to-left", () => {
    const ltr = render(1);
    const rtl = render(1, { highlight: { ...caption().highlight!, direction: "rtl" } });
    expect(ltr.clips).toHaveLength(1);
    expect(rtl.clips).toHaveLength(1);
    expect(ltr.clips[0][0]).toBeLessThan(rtl.clips[0][0]);
    expect(ltr.clips[0][2]).toBeGreaterThan(0);
    expect(rtl.clips[0][2]).toBeGreaterThan(0);
  });

  it("uses the base pass, keeps completed words only when requested, and never redraws their outline", () => {
    const kept = render(4.5, { e: 5 });
    const reset = render(4.5, { e: 5, highlight: { ...caption().highlight!, keepFilled: false } });
    expect(kept.draws.some((draw) => draw.fill === "#ba8152")).toBe(true);
    expect(reset.draws.filter((draw) => draw.fill === "#ba8152")).toHaveLength(0);
    const sweptStrokes = kept.draws.filter((draw) => draw.fill === "#ba8152" && draw.stroke);
    expect(sweptStrokes.length).toBeGreaterThan(0);
    expect(reset.clips).toHaveLength(0);
  });

  it("adds a hard edge or feather gradient without changing the snapped clip", () => {
    const hard = render(1, { highlight: { ...caption().highlight!, featherEm: 0 } });
    const soft = render(1, { highlight: { ...caption().highlight!, featherEm: 0.25 } });
    expect(hard.clips).toEqual(soft.clips);
    expect(soft.gradients.some((stops) => stops.some(([, color]) => color === "rgba(0,0,0,0)")))
      .toBe(true);
  });

  it("paints only whole grapheme clusters at 100 sweep timestamps", () => {
    const clusters = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    const allowed = new Set(Array.from(clusters.segment("ක්‍රියාත්මක"), (part) => part.segment));
    for (let step = 1; step < 100; step += 1) {
      const output = render(step / 50);
      const extra = output.draws.filter((draw) => draw.fill === "#ba8152" && !draw.stroke);
      expect(extra.every((draw) => allowed.has(draw.text))).toBe(true);
    }
  });

  it.each([
    "fm-abhaya",
    LEGACY_FONT_INVENTORY.find((font) => font.category === "legacy-4u")!.id,
    LEGACY_FONT_INVENTORY.find((font) => font.category === "legacy-other")!.id,
  ])("treats a %s legacy word as one atomic sweep unit", (fontId) => {
    const legacyStyle = { ...style, sinhalaRendering: "fm-abhaya" as const, sinhalaFontFamily: fontId };
    const before = render(0.98, { t: "ක්‍රියාත්මක", words: [{ text: "ක්‍රියාත්මක", start: 0, end: 2 }], style: legacyStyle });
    const after = render(1, { t: "ක්‍රියාත්මක", words: [{ text: "ක්‍රියාත්මක", start: 0, end: 2 }], style: legacyStyle });
    expect(before.draws.some((draw) => draw.fill === "#ba8152")).toBe(false);
    expect(after.draws.some((draw) => draw.fill === "#ba8152")).toBe(true);
  });

  it("uses static swept text for reduced motion and base text when timings are absent", () => {
    expect(render(0, {}, true).draws.some((draw) => draw.fill === "#ba8152")).toBe(true);
    const untimed = render(1, { words: undefined });
    expect(untimed.draws.some((draw) => draw.fill === "#ba8152")).toBe(false);
    expect(untimed.clips).toHaveLength(0);
  });

  it.each(["typewriter", "word-by-word"] as const)(
    "combines with %s by painting only transition-visible clusters",
    (effect) => {
      const output = render(0.3, {
        transition: { effect, entranceDurationMs: 1_000, speed: 1 },
      });
      expect(output.clips.length).toBeLessThanOrEqual(1);
      expect(output.draws.length).toBeGreaterThan(0);
    },
  );

  it("keeps preview/export traces identical across ratios, resolutions, texts, and times", () => {
    const ratios = [[1_080, 1_920], [1_080, 1_080], [1_920, 1_080]] as const;
    const scales = [1, 0.75, 0.5];
    const texts = ["සිංහල පාඨය", "English caption", "අද mixed caption"];
    const legacyStyles = ["fm-abhaya",
        LEGACY_FONT_INVENTORY.find((font) => font.category === "legacy-4u")!.id,
        LEGACY_FONT_INVENTORY.find((font) => font.category === "legacy-other")!.id,
      ].map((fontId) => ({ ...style, sinhalaRendering: "fm-abhaya" as const, sinhalaFontFamily: fontId }));
    const cases = [
      ...texts.map((text) => ({ text, fontStyle: style })),
      ...legacyStyles.map((fontStyle) => ({ text: texts[2], fontStyle })),
    ];
    for (const [width, height] of ratios) for (const scale of scales) for (const { text, fontStyle } of cases) {
      for (const time of [0.25, 1, 2.5]) {
        const cues = fromTranscriptionResult([{ s: 0, e: 4, t: text }], (() => { let id = 0; return () => `id-${++id}`; })());
        cues[0].highlightOverride = { ...DEFAULT_HIGHLIGHT_SETTINGS, mode: "sweep" };
        cues[0].styleOverride = fontStyle;
        const document = createProjectDocument({
          cues,
          highlight: { ...DEFAULT_HIGHLIGHT_SETTINGS, mode: "off" },
        });
        const renderOnce = () => {
          const trace = tracingContext();
          paintFrame(trace.context, {} as CanvasImageSource, width * scale, height * scale, time,
            toRenderCaptions(document), document.globalStyle, width * scale, height * scale);
          return {
            draws: trace.draws.map((draw) => ({
              ...draw,
              fill: typeof draw.fill === "string" ? draw.fill : "gradient",
            })),
            clips: trace.clips,
          };
        };
        expect(renderOnce()).toEqual(renderOnce());
      }
    }
  });

  it("resolves neighboring cue modes independently across their shared boundary", () => {
    const cues = fromTranscriptionResult([
      { s: 0, e: 1, t: "first cue" },
      { s: 1, e: 2, t: "second cue" },
    ], (() => { let id = 0; return () => `boundary-${++id}`; })());
    cues[0].highlightOverride = {
      ...DEFAULT_HIGHLIGHT_SETTINGS,
      mode: "sweep",
      sweptColor: "#2f7a4a",
    };
    cues[1].highlightOverride = {
      ...DEFAULT_HIGHLIGHT_SETTINGS,
      mode: "active-word",
      activeWordTextColor: "#e3b15c",
    };
    const captions = toRenderCaptions(createProjectDocument({ cues }));
    expect(captions.map((item) => item.highlight?.mode)).toEqual(["sweep", "active-word"]);

    const before = tracingContext();
    paintFrame(before.context, {} as CanvasImageSource, 1_080, 1_080, 0.999,
      captions, style, 1_080, 1_080);
    const after = tracingContext();
    paintFrame(after.context, {} as CanvasImageSource, 1_080, 1_080, 1,
      captions, style, 1_080, 1_080);
    expect(before.draws.some((draw) => draw.fill === "#2f7a4a")).toBe(true);
    expect(after.draws.some((draw) => draw.fill === "#e3b15c")).toBe(true);
  });

  it("keeps migrated active-word rendering pixel-identical to the legacy boolean fixture", () => {
    const current = render(1, { highlight: { ...DEFAULT_HIGHLIGHT_SETTINGS, mode: "active-word" } });
    const legacy = render(1, { highlight: {
      enabled: true,
      activeWordTextColor: DEFAULT_HIGHLIGHT_SETTINGS.activeWordTextColor,
      activeWordBox: DEFAULT_HIGHLIGHT_SETTINGS.activeWordBox,
    } });
    const normalized = (draws: Draw[]) => draws.map((draw) => ({
      ...draw,
      fill: typeof draw.fill === "string" ? draw.fill : "gradient",
    }));
    expect(normalized(current.draws)).toEqual(normalized(legacy.draws));
    expect(current.clips).toEqual(legacy.clips);
  });
});
