import { expect, test } from "@playwright/test";

import type { StyleEngineBenchmarkResult } from "../lib/renderer/styleEngineBenchmark";

test("keeps worst-case cached gradient and glow drawing inside the canvas budget", async ({ page }) => {
  await page.goto("/dev/style-engine-benchmark");
  const probe = page.locator("[data-benchmark-status]");
  await expect(probe).toHaveAttribute("data-benchmark-status", "ready", {
    timeout: 120_000,
  });
  const result = JSON.parse(
    await page.locator("[data-benchmark-result]").textContent() ?? "{}",
  ) as StyleEngineBenchmarkResult;

  console.log(`STYLE_ENGINE_BENCHMARK=${JSON.stringify(result)}`);
  expect(result.fixture).toMatchObject({
    codePoints: 200,
    alternatingRuns: 50,
    renderedLines: 2,
  });
  expect(result.fixture.graphemeClusters).toBeLessThanOrEqual(100);
  expect(Object.values(result.gates).every(Boolean)).toBe(true);
});
