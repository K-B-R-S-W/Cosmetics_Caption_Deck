import { describe, expect, it } from "vitest";

import {
  inspectLegacyBenchmarkFixture,
  LEGACY_BENCHMARK_LIMITS,
  LEGACY_BENCHMARK_TEXT,
} from "./benchmarkFixture";

describe("Phase 3A worst-case benchmark fixture", () => {
  it("is Unicode source text at the exact code-point and run limits", () => {
    expect(inspectLegacyBenchmarkFixture()).toEqual({
      codePoints: 200,
      graphemeClusters: 100,
      alternatingRuns: 50,
    });
    expect(inspectLegacyBenchmarkFixture().graphemeClusters)
      .toBeLessThanOrEqual(LEGACY_BENCHMARK_LIMITS.graphemeClusters);
  });

  it("is deterministic", () => {
    expect(LEGACY_BENCHMARK_TEXT).toBe(
      Array.from({ length: 25 }, (_, index) =>
        `${index === 0 ? "කෝංක" : "කෝං"} A`
      ).join(" "),
    );
  });
});
