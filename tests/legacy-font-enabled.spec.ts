import { writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";

import legacyCatalog from "../data/fonts/legacy-font-bundled-inventory.json";
import { LEGACY_GOLDEN_SENTENCES } from "../lib/legacyFonts/goldenSentences";
import { signInForTest } from "./helpers/auth";

const EDITOR_URL = "http://localhost:3000/editor";
const EVIDENCE_PATH = path.join(
  process.cwd(),
  "Test/evidence/phase3_6-legacy-font-enabled-browser.json",
);

test("startup requests no legacy font until the user selects one", async ({ page }) => {
  const legacyRequests: string[] = [];
  page.on("request", (request) => {
    const pathname = new URL(request.url()).pathname;
    if (pathname.startsWith("/fonts/legacy/")) legacyRequests.push(pathname);
  });
  await signInForTest(page);
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.getByRole("tab", { name: "Styles" }).click();
  await page.getByRole("radiogroup", { name: "Caption style section" })
    .getByText("Fonts", { exact: true }).click();
  expect(legacyRequests).toEqual([]);

  const selected = legacyCatalog.enabled.find((font) => font.category === "legacy-4u")!;
  await page.getByLabel("Search sinhala font").fill(selected.sourceFileName);
  await page.locator(`input[type="radio"][value="${selected.id}"]`).focus();
  await expect.poll(() => legacyRequests).toContain(selected.assetPath);
});

test("all 113 enabled legacy fonts load and render golden sentence 1 in Chromium", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await page.goto("http://localhost:3000/");
  const largest = legacyCatalog.enabled.reduce((current, font) =>
    font.sizeBytes > current.sizeBytes ? font : current);
  const goldenDrawingText = LEGACY_GOLDEN_SENTENCES[0].expectedRuns
    .map((run) => run.drawingText)
    .join("");

  const result = await page.evaluate(async ({ fonts, largestId, goldenText }) => {
    const loadAndRender = async (font: (typeof fonts)[number], cacheBust = "") => {
      const startedAt = performance.now();
      const face = new FontFace(
        font.family,
        `url("${font.assetPath}${cacheBust}")`,
        { weight: "400" },
      );
      await face.load();
      document.fonts.add(face);
      const loadMs = performance.now() - startedAt;
      const canvas = document.createElement("canvas");
      canvas.width = 1_600;
      canvas.height = 180;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("Canvas 2D context unavailable");
      context.fillStyle = "#000";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = "#fff";
      context.font = `72px "${font.family}"`;
      context.fillText(goldenText, 12, 110);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let inkPixels = 0;
      for (let index = 0; index < pixels.length; index += 4) {
        if (pixels[index] !== 0 || pixels[index + 1] !== 0 || pixels[index + 2] !== 0) {
          inkPixels += 1;
        }
      }
      return { id: font.id, loadMs, inkPixels };
    };

    const largestFont = fonts.find((font) => font.id === largestId)!;
    const cold = await loadAndRender(largestFont, `?cold=${Date.now()}`);
    const loaded: Array<{ id: string; loadMs: number; inkPixels: number }> = [];
    for (let index = 0; index < fonts.length; index += 10) {
      loaded.push(...await Promise.all(fonts.slice(index, index + 10).map((font) =>
        loadAndRender(font))));
    }
    return { cold, loaded };
  }, {
    fonts: legacyCatalog.enabled.map(({ id, family, assetPath }) => ({ id, family, assetPath })),
    largestId: largest.id,
    goldenText: goldenDrawingText,
  });

  expect(result.loaded).toHaveLength(113);
  expect(result.loaded.every((font) => font.inkPixels > 0)).toBe(true);
  expect(result.cold.inkPixels).toBeGreaterThan(0);
  await writeFile(EVIDENCE_PATH, `${JSON.stringify({
    recordedAt: new Date().toISOString(),
    browser: testInfo.project.name || "chromium",
    enabledFontsLoaded: result.loaded.length,
    goldenSentenceId: 1,
    largestFont: {
      id: largest.id,
      sourceFileName: largest.sourceFileName,
      sizeBytes: largest.sizeBytes,
      coldLoadMs: Number(result.cold.loadMs.toFixed(1)),
    },
    failures: [],
  }, null, 2)}\n`, "utf8");
});
