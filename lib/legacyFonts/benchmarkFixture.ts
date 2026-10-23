import { measureCaptionText } from "@/lib/captions/textLimits";
import { uni2fm } from "./converter";

export const LEGACY_BENCHMARK_LIMITS = Object.freeze({
  codePoints: 200,
  graphemeClusters: 100,
  alternatingRuns: 50,
  renderedLines: 2,
});

// The decomposed ෝ sign normalizes to the same stored/displayed Sinhala as කෝං,
// while exercising the code-point ceiling without inventing persisted FM keys.
const SINHALA_CLUSTER = "කෝං";
const LATIN_CLUSTER = "A";

function buildWorstCaseText(): string {
  const segments: string[] = [];
  for (let index = 0; index < 25; index += 1) {
    segments.push(index === 0 ? `${SINHALA_CLUSTER}ක` : SINHALA_CLUSTER);
    segments.push(LATIN_CLUSTER);
  }
  return segments.join(" ");
}

export const LEGACY_BENCHMARK_TEXT = buildWorstCaseText();

export function inspectLegacyBenchmarkFixture() {
  const measurement = measureCaptionText(LEGACY_BENCHMARK_TEXT);
  const converted = uni2fm(LEGACY_BENCHMARK_TEXT);
  return Object.freeze({
    ...measurement,
    alternatingRuns: converted.runs.length,
  });
}
