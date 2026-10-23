import { expect, test } from "@playwright/test";

import type { LegacyBenchmarkResult } from "../lib/legacyFonts/benchmark";

test.skip(
  process.env.RUN_LEGACY_BENCHMARK !== "1",
  "Set RUN_LEGACY_BENCHMARK=1 to run the local browser benchmark.",
);

test("measures the Phase 3A worst-case legacy caption", async ({ page }) => {
  await page.goto("/dev/legacy-benchmark");
  const probe = page.locator("[data-benchmark-status]");
  await expect(probe).toHaveAttribute("data-benchmark-status", "ready", {
    timeout: 120_000,
  });
  const result = JSON.parse(
    await page.locator("[data-benchmark-result]").textContent() ?? "{}",
  ) as LegacyBenchmarkResult;

  console.log(`PHASE3A_BENCHMARK=${JSON.stringify(result)}`);
  expect(result.fixture).toMatchObject({
    codePoints: 200,
    alternatingRuns: 50,
    legacyRenderedLines: 2,
  });
  expect(result.fixture.graphemeClusters).toBeLessThanOrEqual(100);
  expect(Object.values(result.gates).every(Boolean)).toBe(true);
});
