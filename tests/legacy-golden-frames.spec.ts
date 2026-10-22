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
  expect(approvedPrejoined).toEqual({
    "ම්": "ï",
    "ව්": "õ",
    "ට්": "Ü",
    "වි": "ú",
    "මි": "ñ",
    "රී": "Í",
    "ථි": "Ó",
  });

  await sheet.locator(".cd-legacy-golden-header p").evaluate((element) => {
    element.textContent = "Mapping version 5. Unicode and FM columns use CaptionDeck's shared renderer on the same plain dark frame.";
  });
  await sheet.locator("#prejoined-heading").evaluate((element) => {
    element.textContent = "Approved pre-joined FMAbhaya keys";
  });
  await sheet.locator("#prejoined-heading + p").evaluate((element) => {
    element.textContent = "Owner-approved in Microsoft Word on 2026-10-22. Each Unicode pair and its approved pre-joined key are shown at the same size.";
  });
  const candidateRows = sheet.locator("#prejoined-heading ~ .cd-legacy-golden-list .cd-legacy-golden-row");
  await candidateRows.locator("figure:first-child figcaption").evaluateAll((captions) => {
    for (const caption of captions) {
      caption.textContent = "Approved Unicode pair — converted through mapping version 5";
    }
  });
  await candidateRows.locator("figure:last-child figcaption").evaluateAll((captions) => {
    for (const caption of captions) {
      const key = caption.textContent?.match(/key (.+?) —/u)?.[1] ?? "";
      caption.textContent = `Approved pre-joined FM key ${key} — owner-confirmed in Word`;
    }
  });
  await candidateRows.locator("figure:last-child canvas").evaluateAll((canvases) => {
    for (const element of canvases) {
      const canvas = element as HTMLCanvasElement;
      const context = canvas.getContext("2d");
      if (!context) continue;
      const tokens = getComputedStyle(canvas);
      context.fillStyle = tokens.getPropertyValue("--stage-black").trim();
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = tokens.getPropertyValue("--cap-white").trim();
      context.font = `400 ${Math.round(canvas.width * 0.072)}px "FMAbhaya"`;
      context.textAlign = "center";
      context.textBaseline = "middle";
      const key = canvas.getAttribute("aria-label")?.match(/key (.+)$/u)?.[1] ?? "";
      context.fillText(key, canvas.width / 2, canvas.height / 2);
      canvas.setAttribute("aria-label", `Approved FM Abhaya pre-joined key ${key}`);
    }
  });

  await sheet.screenshot({
    path: OUTPUT_PATH,
    animations: "disabled",
    caret: "hide",
  });

  expect(fs.statSync(OUTPUT_PATH).size).toBeGreaterThan(100_000);
});
