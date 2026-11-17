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
    "දු": "ÿ",
    "දූ": "¥",
    "ච්": "É",
    "චි": "Ñ",
    "චී": "Ö",
    "ඳු": "ª",
    "ඳූ": "÷",
    "ඹ්": "ò",
    "ඞ්": "Ù",
    "ඩ්": "â",
  });

  await sheet.locator(".cd-legacy-golden-header p").evaluate((element) => {
    element.textContent = "Mapping version 8. Unicode and FM columns use CaptionDeck's shared renderer on the same plain dark frame.";
  });
  await sheet.locator("#prejoined-heading").evaluate((element) => {
    element.textContent = "Approved pre-joined FMAbhaya keys";
  });
  await sheet.locator("#prejoined-heading + p").evaluate((element) => {
    element.textContent = "Seventeen halant/sign pairs owner-approved in Microsoft Word through 2026-10-23. Each Unicode pair and its approved pre-joined key are shown at the same size.";
  });
  const candidateRows = sheet.locator("#prejoined-heading ~ .cd-legacy-golden-list .cd-legacy-golden-row");
  await candidateRows.locator("figure:first-child figcaption").evaluateAll((captions) => {
    for (const caption of captions) {
      caption.textContent = "Approved Unicode pair — converted through mapping version 8";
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

  const reviewedPairAdditions = [
    ["දු", "ÿ"],
    ["දූ", "¥"],
    ["ච්", "É"],
    ["චි", "Ñ"],
    ["චී", "Ö"],
    ["ඳු", "ª"],
    ["ඳූ", "÷"],
    ["ඹ්", "ò"],
    ["ඞ්", "Ù"],
    ["ඩ්", "â"],
  ] as const;
  await sheet.locator("#prejoined-heading ~ .cd-legacy-golden-list").evaluate(
    (list, pairs) => {
      const tokens = getComputedStyle(list);
      const draw = (canvas: HTMLCanvasElement, text: string, family: string) => {
        const context = canvas.getContext("2d");
        if (!context) return;
        context.fillStyle = tokens.getPropertyValue("--stage-black").trim();
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.fillStyle = tokens.getPropertyValue("--cap-white").trim();
        context.font = `400 ${Math.round(canvas.width * 0.072)}px "${family}"`;
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText(text, canvas.width / 2, canvas.height / 2);
      };

      for (const [unicode, key] of pairs) {
        const row = document.createElement("article");
        row.className = "cd-legacy-golden-row";
        const title = document.createElement("h3");
        title.textContent = `${unicode} / ${key}`;
        row.append(title);
        const pair = document.createElement("div");
        pair.className = "cd-legacy-golden-pair";
        for (const [text, family, captionText, label] of [
          [unicode, "Noto Sans Sinhala", "Approved Unicode pair — mapping version 8", `Unicode pair ${unicode}`],
          [key, "FMAbhaya", `Approved pre-joined FM key ${key} — owner-confirmed in Word`, `Approved FM Abhaya pre-joined key ${key}`],
        ]) {
          const figure = document.createElement("figure");
          const canvas = document.createElement("canvas");
          canvas.width = 720;
          canvas.height = 220;
          canvas.setAttribute("aria-label", label);
          draw(canvas, text, family);
          const caption = document.createElement("figcaption");
          caption.textContent = captionText;
          figure.append(canvas, caption);
          pair.append(figure);
        }
        row.append(pair);
        list.append(row);
      }
    },
    reviewedPairAdditions,
  );
  await expect(sheet.locator("canvas")).toHaveCount(54);

  await sheet.screenshot({
    path: OUTPUT_PATH,
    animations: "disabled",
    caret: "hide",
  });

  expect(fs.statSync(OUTPUT_PATH).size).toBeGreaterThan(100_000);
});
