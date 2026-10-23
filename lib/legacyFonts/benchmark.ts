import { DEFAULT_GLOBAL_STYLE } from "@/lib/captions/document";
import { ensureRenderingFontsLoaded } from "@/lib/fonts/fontLoader";
import {
  clearCaptionLayoutCacheForTests,
  paintFrame,
  prepareCaptionLayout,
  type RenderStyle,
} from "@/lib/renderer/canvasRenderer";
import { uni2fm } from "./converter";
import {
  inspectLegacyBenchmarkFixture,
  LEGACY_BENCHMARK_LIMITS,
  LEGACY_BENCHMARK_TEXT,
} from "./benchmarkFixture";
import {
  clearLegacyRenderCacheForTests,
  prepareLegacyRenderRuns,
  splitLegacyConvertedRuns,
} from "./rendering";

const SAMPLE_COUNT = 60;
const DRAW_SAMPLE_COUNT = 120;
const CANVAS_WIDTH = 1920;
const CANVAS_HEIGHT = 1080;

export type BenchmarkSummary = Readonly<{
  rawMs: readonly number[];
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
}>;

export type LegacyBenchmarkResult = Readonly<{
  capturedAt: string;
  device: Readonly<{
    userAgent: string;
    platform: string;
    hardwareConcurrency: number | null;
    deviceMemoryGiB: number | null;
    viewport: string;
  }>;
  fixture: ReturnType<typeof inspectLegacyBenchmarkFixture> & Readonly<{
    canvas: string;
    legacyRenderedLines: number;
    unicodeRenderedLines: number;
  }>;
  timings: Readonly<{
    converter: BenchmarkSummary;
    runSplitting: BenchmarkSummary;
    legacyWidthMeasurement: BenchmarkSummary;
    unicodeWidthMeasurement: BenchmarkSummary;
    conversionAndMeasurement: BenchmarkSummary;
    coldFontLoadMs: number;
    warmFontCacheHit: BenchmarkSummary;
    legacyCachedFrameDraw: BenchmarkSummary;
    unicodeCachedFrameDraw: BenchmarkSummary;
    legacyDrawOverhead: BenchmarkSummary;
  }>;
  gates: Readonly<{
    conversionAndMeasurementP95AtMost5Ms: boolean;
    legacyDrawOverheadAtMost3Point3Ms30Fps: boolean;
    legacyDrawOverheadAtMost1Point7Ms60Fps: boolean;
    totalCanvasAtMost26Point7Ms30Fps: boolean;
    totalCanvasAtMost13Point3Ms60Fps: boolean;
  }>;
}>;

function rounded(value: number): number {
  return Number(value.toFixed(4));
}

function summarize(samples: readonly number[]): BenchmarkSummary {
  const sorted = [...samples].sort((left, right) => left - right);
  const percentile = (fraction: number) =>
    sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)] ?? 0;
  return Object.freeze({
    rawMs: Object.freeze(samples.map(rounded)),
    p50Ms: rounded(percentile(0.5)),
    p95Ms: rounded(percentile(0.95)),
    maxMs: rounded(sorted.at(-1) ?? 0),
  });
}

function measure(samples: number, operation: () => void): BenchmarkSummary {
  const values: number[] = [];
  for (let index = 0; index < samples; index += 1) {
    const started = performance.now();
    operation();
    values.push(performance.now() - started);
  }
  return summarize(values);
}

async function measureAsync(
  samples: number,
  operation: () => Promise<unknown>,
): Promise<BenchmarkSummary> {
  const values: number[] = [];
  for (let index = 0; index < samples; index += 1) {
    const started = performance.now();
    await operation();
    values.push(performance.now() - started);
  }
  return summarize(values);
}

function benchmarkStyle(
  sinhalaRendering: "unicode" | "fm-abhaya",
  colors: Readonly<{ fill: string; outline: string }>,
): RenderStyle {
  return {
    ...DEFAULT_GLOBAL_STYLE,
    sinhalaRendering,
    fontFamily: "inter",
    fontSize: 0.018,
    fontWeight: 400,
    italic: false,
    letterSpacingEm: 0,
    lineHeight: 1.35,
    alignment: "center",
    fillColor: colors.fill,
    outlineColor: colors.outline,
    outlineWidthEm: 0,
    shadowColor: "transparent",
    shadowBlurEm: 0,
    shadowOffsetXEm: 0,
    shadowOffsetYEm: 0,
    background: {
      mode: "none",
      color: colors.outline,
      opacity: 0,
      paddingEm: 0,
      radiusEm: 0,
    },
    maxLineWidth: 0.92,
    placement: {
      x: 0.5,
      y: 0.72,
      clampToFrame: true,
      snapToSafeZone: false,
    },
  };
}

export async function runLegacyBrowserBenchmark(): Promise<LegacyBenchmarkResult> {
  if (typeof document === "undefined") {
    throw new Error("The legacy benchmark requires a browser canvas.");
  }
  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_WIDTH;
  canvas.height = CANVAS_HEIGHT;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("A two-dimensional canvas is required.");
  const source = document.createElement("canvas");
  source.width = CANVAS_WIDTH;
  source.height = CANVAS_HEIGHT;
  const sourceContext = source.getContext("2d", { alpha: false });
  if (!sourceContext) throw new Error("A source canvas is required.");
  const rootStyle = getComputedStyle(document.documentElement);
  const colors = {
    fill: rootStyle.getPropertyValue("--cap-white").trim(),
    outline: rootStyle.getPropertyValue("--stage-black").trim(),
  };
  if (!colors.fill || !colors.outline) {
    throw new Error("CaptionDeck color tokens are required for the benchmark.");
  }
  sourceContext.fillStyle = rootStyle.getPropertyValue("--surface-1").trim();
  sourceContext.fillRect(0, 0, source.width, source.height);

  const coldFontStarted = performance.now();
  await ensureRenderingFontsLoaded("fm-abhaya");
  const coldFontLoadMs = rounded(performance.now() - coldFontStarted);
  const warmFontCacheHit = await measureAsync(20, () =>
    ensureRenderingFontsLoaded("fm-abhaya")
  );

  const legacyStyle = benchmarkStyle("fm-abhaya", colors);
  const unicodeStyle = benchmarkStyle("unicode", colors);
  clearCaptionLayoutCacheForTests();
  const legacyLayout = prepareCaptionLayout(
    context,
    LEGACY_BENCHMARK_TEXT,
    CANVAS_WIDTH,
    legacyStyle,
  );
  clearCaptionLayoutCacheForTests();
  const unicodeLayout = prepareCaptionLayout(
    context,
    LEGACY_BENCHMARK_TEXT,
    CANVAS_WIDTH,
    unicodeStyle,
  );
  if (legacyLayout.lines.length !== LEGACY_BENCHMARK_LIMITS.renderedLines) {
    throw new Error(
      `Benchmark fixture rendered ${legacyLayout.lines.length} legacy lines instead of two.`,
    );
  }

  for (let index = 0; index < 10; index += 1) uni2fm(LEGACY_BENCHMARK_TEXT);
  const converter = measure(SAMPLE_COUNT, () => {
    uni2fm(LEGACY_BENCHMARK_TEXT);
  });
  const converted = uni2fm(LEGACY_BENCHMARK_TEXT);
  const runSplitting = measure(SAMPLE_COUNT, () => {
    splitLegacyConvertedRuns(converted);
  });

  prepareLegacyRenderRuns(LEGACY_BENCHMARK_TEXT);
  const legacyWidthMeasurement = measure(SAMPLE_COUNT, () => {
    clearCaptionLayoutCacheForTests();
    prepareCaptionLayout(context, LEGACY_BENCHMARK_TEXT, CANVAS_WIDTH, legacyStyle);
  });
  const unicodeWidthMeasurement = measure(SAMPLE_COUNT, () => {
    clearCaptionLayoutCacheForTests();
    prepareCaptionLayout(context, LEGACY_BENCHMARK_TEXT, CANVAS_WIDTH, unicodeStyle);
  });
  const conversionAndMeasurement = measure(SAMPLE_COUNT, () => {
    clearLegacyRenderCacheForTests();
    clearCaptionLayoutCacheForTests();
    prepareCaptionLayout(context, LEGACY_BENCHMARK_TEXT, CANVAS_WIDTH, legacyStyle);
  });

  const caption = (style: RenderStyle) => [{
    s: 0,
    e: 10,
    t: LEGACY_BENCHMARK_TEXT,
    style,
  }];
  prepareCaptionLayout(context, LEGACY_BENCHMARK_TEXT, CANVAS_WIDTH, legacyStyle);
  prepareCaptionLayout(context, LEGACY_BENCHMARK_TEXT, CANVAS_WIDTH, unicodeStyle);
  for (let index = 0; index < 10; index += 1) {
    paintFrame(context, source, CANVAS_WIDTH, CANVAS_HEIGHT, 1, caption(legacyStyle), legacyStyle, CANVAS_WIDTH, CANVAS_HEIGHT);
    paintFrame(context, source, CANVAS_WIDTH, CANVAS_HEIGHT, 1, caption(unicodeStyle), unicodeStyle, CANVAS_WIDTH, CANVAS_HEIGHT);
  }
  const legacyDrawSamples: number[] = [];
  const unicodeDrawSamples: number[] = [];
  const overheadSamples: number[] = [];
  for (let index = 0; index < DRAW_SAMPLE_COUNT; index += 1) {
    const unicodeStarted = performance.now();
    paintFrame(context, source, CANVAS_WIDTH, CANVAS_HEIGHT, 1, caption(unicodeStyle), unicodeStyle, CANVAS_WIDTH, CANVAS_HEIGHT);
    const unicodeDuration = performance.now() - unicodeStarted;
    const legacyStarted = performance.now();
    paintFrame(context, source, CANVAS_WIDTH, CANVAS_HEIGHT, 1, caption(legacyStyle), legacyStyle, CANVAS_WIDTH, CANVAS_HEIGHT);
    const legacyDuration = performance.now() - legacyStarted;
    unicodeDrawSamples.push(unicodeDuration);
    legacyDrawSamples.push(legacyDuration);
    overheadSamples.push(Math.max(0, legacyDuration - unicodeDuration));
  }
  const legacyCachedFrameDraw = summarize(legacyDrawSamples);
  const unicodeCachedFrameDraw = summarize(unicodeDrawSamples);
  const legacyDrawOverhead = summarize(overheadSamples);
  const navigatorWithMemory = navigator as Navigator & { deviceMemory?: number };

  return Object.freeze({
    capturedAt: new Date().toISOString(),
    device: Object.freeze({
      userAgent: navigator.userAgent,
      platform: navigator.platform,
      hardwareConcurrency: navigator.hardwareConcurrency || null,
      deviceMemoryGiB: navigatorWithMemory.deviceMemory ?? null,
      viewport: `${window.innerWidth}x${window.innerHeight}`,
    }),
    fixture: Object.freeze({
      ...inspectLegacyBenchmarkFixture(),
      canvas: `${CANVAS_WIDTH}x${CANVAS_HEIGHT}`,
      legacyRenderedLines: legacyLayout.lines.length,
      unicodeRenderedLines: unicodeLayout.lines.length,
    }),
    timings: Object.freeze({
      converter,
      runSplitting,
      legacyWidthMeasurement,
      unicodeWidthMeasurement,
      conversionAndMeasurement,
      coldFontLoadMs,
      warmFontCacheHit,
      legacyCachedFrameDraw,
      unicodeCachedFrameDraw,
      legacyDrawOverhead,
    }),
    gates: Object.freeze({
      conversionAndMeasurementP95AtMost5Ms: conversionAndMeasurement.p95Ms <= 5,
      legacyDrawOverheadAtMost3Point3Ms30Fps: legacyDrawOverhead.p95Ms <= 3.3,
      legacyDrawOverheadAtMost1Point7Ms60Fps: legacyDrawOverhead.p95Ms <= 1.7,
      totalCanvasAtMost26Point7Ms30Fps: legacyCachedFrameDraw.p95Ms <= 26.7,
      totalCanvasAtMost13Point3Ms60Fps: legacyCachedFrameDraw.p95Ms <= 13.3,
    }),
  });
}
