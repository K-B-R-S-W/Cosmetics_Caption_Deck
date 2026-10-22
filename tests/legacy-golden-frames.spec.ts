import fs from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { approvedPrejoined } from "../lib/legacyFonts/mappingData";

const OUTPUT_PATH = path.resolve(
  process.cwd(),
  "Test/evidence/phase3a-golden-frames/fmabhaya-golden-and-prejoined-contact-sheet.png",
);

test("writes the deterministic FMAbhaya golden and pre-joined comparison sheet", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("captiondeck-theme", "dark");
  });
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/dev/legacy-golden-frames");

  const sheet = page.locator(".cd-legacy-golden-review");
  await expect(sheet).toHaveAttribute("data-font-status", "loaded");
  await expect(sheet).toHaveAttribute("data-render-status", "ready");
  await expect(sheet.locator("canvas")).toHaveCount(34);
  expect(approvedPrejoined).toEqual({});

  await sheet.screenshot({
    path: OUTPUT_PATH,
    animations: "disabled",
    caret: "hide",
  });

  expect(fs.statSync(OUTPUT_PATH).size).toBeGreaterThan(100_000);
});
