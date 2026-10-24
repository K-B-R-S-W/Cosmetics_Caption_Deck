import { DEFAULT_GLOBAL_STYLE } from "@/lib/captions/document";
import {
  LEGACY_BENCHMARK_TEXT,
  inspectLegacyBenchmarkFixture,
} from "@/lib/legacyFonts/benchmarkFixture";
import {
  clearCaptionLayoutCacheForTests,
  paintFrame,
  prepareCaptionLayout,
  type RenderStyle,
} from "./canvasRenderer";

const SAMPLE_COUNT = 120;
const WIDTH = 1_920;
const HEIGHT = 1_080;

export type StyleEngineBenchmarkSummary = Readonly<{
  rawMs: readonly number[];
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
}>;

export type StyleEngineBenchmarkResult = Readonly<{
  capturedAt: string;
  device: Readonly<{
    userAgent: string;
    platform: string;
    hardwareConcurrency: number | null;
    deviceMemoryGiB: number | null;
  }>;
  fixture: ReturnType<typeof inspectLegacyBenchmarkFixture> & Readonly<{
    canvas: string;
    renderedLines: number;
  }>;
  baseline: StyleEngineBenchmarkSummary;
  gradientGlow: StyleEngineBenchmarkSummary;
  incrementalGlowCost: StyleEngineBenchmarkSummary;
  gates: Readonly<{
    incrementalAtMost3Point3Ms30Fps: boolean;
    incrementalAtMost1Point7Ms60Fps: boolean;
    totalAtMost26Point7Ms30Fps: boolean;
    totalAtMost13Point3Ms60Fps: boolean;
  }>;
}>;

function rounded(value: number): number {
  return Number(value.toFixed(4));
}

function summarize(samples: readonly number[]): StyleEngineBenchmarkSummary {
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

function benchmarkStyle(withGlow: boolean): RenderStyle {
  return {
    ...DEFAULT_GLOBAL_STYLE,
    sinhalaRendering: "fm-abhaya",
    fontSize: 0.018,
    fontWeight: 400,
    outlineWidthEm: 0.12,
    textFill: {
      mode: "linear-gradient",
      stops: ["#f8f2ea", "#dcaf86", "#8e5d38"],
      angleDeg: 30,
    },
    firstWordAccentColor: "#ba8152",
    glow: withGlow
      ? { color: "#dcaf86", blurEm: 0.5, strength: 0.8 }
      : { color: "#dcaf86", blurEm: 0, strength: 0 },
    placement: {
      x: 0.5,
      y: 0.72,
      clampToFrame: true,
      snapToSafeZone: false,
    },
  };
}

export function runStyleEngineBrowserBenchmark(): StyleEngineBenchmarkResult {
  if (typeof document === "undefined") {
    throw new Error("The style-engine benchmark requires a browser canvas.");
  }
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("A two-dimensional canvas is required.");
  const source = document.createElement("canvas");
  source.width = WIDTH;
  source.height = HEIGHT;

  const baselineStyle = benchmarkStyle(false);
  const glowStyle = benchmarkStyle(true);
  clearCaptionLayoutCacheForTests();
  const layout = prepareCaptionLayout(context, LEGACY_BENCHMARK_TEXT, WIDTH, glowStyle);
  prepareCaptionLayout(context, LEGACY_BENCHMARK_TEXT, WIDTH, baselineStyle);
  const caption = (style: RenderStyle) => [{
    s: 0,
    e: 10,
    t: LEGACY_BENCHMARK_TEXT,
    style,
  }];
  for (let index = 0; index < 10; index += 1) {
    paintFrame(context, source, WIDTH, HEIGHT, 1, caption(baselineStyle), baselineStyle, WIDTH, HEIGHT);
    paintFrame(context, source, WIDTH, HEIGHT, 1, caption(glowStyle), glowStyle, WIDTH, HEIGHT);
  }

  const baselineSamples: number[] = [];
  const glowSamples: number[] = [];
  const incrementalSamples: number[] = [];
  for (let index = 0; index < SAMPLE_COUNT; index += 1) {
    const baselineStarted = performance.now();
    paintFrame(context, source, WIDTH, HEIGHT, 1, caption(baselineStyle), baselineStyle, WIDTH, HEIGHT);
    const baselineMs = performance.now() - baselineStarted;
    const glowStarted = performance.now();
    paintFrame(context, source, WIDTH, HEIGHT, 1, caption(glowStyle), glowStyle, WIDTH, HEIGHT);
    const glowMs = performance.now() - glowStarted;
    baselineSamples.push(baselineMs);
    glowSamples.push(glowMs);
    incrementalSamples.push(Math.max(0, glowMs - baselineMs));
  }
  const baseline = summarize(baselineSamples);
  const gradientGlow = summarize(glowSamples);
  const incrementalGlowCost = summarize(incrementalSamples);
  const navigatorWithMemory = navigator as Navigator & { deviceMemory?: number };

  return Object.freeze({
    capturedAt: new Date().toISOString(),
    device: Object.freeze({
      userAgent: navigator.userAgent,
      platform: navigator.platform,
      hardwareConcurrency: navigator.hardwareConcurrency || null,
      deviceMemoryGiB: navigatorWithMemory.deviceMemory ?? null,
    }),
    fixture: Object.freeze({
      ...inspectLegacyBenchmarkFixture(),
      canvas: `${WIDTH}x${HEIGHT}`,
      renderedLines: layout.lines.length,
    }),
    baseline,
    gradientGlow,
    incrementalGlowCost,
    gates: Object.freeze({
      incrementalAtMost3Point3Ms30Fps: incrementalGlowCost.p95Ms <= 3.3,
      incrementalAtMost1Point7Ms60Fps: incrementalGlowCost.p95Ms <= 1.7,
      totalAtMost26Point7Ms30Fps: gradientGlow.p95Ms <= 26.7,
      totalAtMost13Point3Ms60Fps: gradientGlow.p95Ms <= 13.3,
    }),
  });
}
