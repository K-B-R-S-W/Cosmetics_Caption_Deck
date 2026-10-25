import fs from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { LEGACY_GOLDEN_SENTENCES } from "../lib/legacyFonts/goldenSentences";
import { uni2fm } from "../lib/legacyFonts/converter";

type QaFont = {
  displayName: string;
  canonicalPath: string;
  aliases: string[];
  sha256: string;
  releaseStatus: string;
  ownerQuickCheck: "likely-incompatible" | "not-flagged";
  coverage: { present: number; required: number; percent: number };
};

type QaInventory = {
  mappingVersion: number;
  counts: { qaPaths: number; qaDistinctHashes: number; sheetCount: number };
  fonts: QaFont[];
};

const ROOT = process.cwd();
const OUTPUT_DIRECTORY = path.join(ROOT, "Test", "evidence", "phase3_6-legacy-font-qa");
const inventory = JSON.parse(
  fs.readFileSync(path.join(ROOT, "data", "fonts", "legacy-font-qa-inventory.json"), "utf8"),
) as QaInventory;
const sentences = LEGACY_GOLDEN_SENTENCES.map((sentence) => ({
  id: sentence.id,
  drawingText: uni2fm(sentence.unicode).runs
    .filter((run) => run.encoding === "fm")
    .map((run) => run.drawingText)
    .join(""),
}));

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function chunks<T>(values: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < values.length; index += size) result.push(values.slice(index, index + size));
  return result;
}

function fontFace(font: QaFont, family: string) {
  const bytes = fs.readFileSync(path.join(ROOT, font.canonicalPath));
  return `@font-face{font-family:"${family}";src:url(data:font/ttf;base64,${bytes.toString("base64")}) format("truetype");font-weight:400;font-style:normal;font-display:block;}`;
}

test("attempts each distinct Stage 2E QA binary once across labeled contact sheets", async ({ page }) => {
  expect(inventory.counts).toMatchObject({ qaPaths: 130, qaDistinctHashes: 123, sheetCount: 7 });
  expect(inventory.fonts.flatMap((font) => font.aliases).filter((fontPath) => fontPath.includes("/Legacy-other/"))).toHaveLength(88);
  expect(new Set(inventory.fonts.map((font) => font.sha256)).size).toBe(inventory.fonts.length);
  expect(inventory.fonts.every((font) => font.releaseStatus === "ready-for-owner-qa")).toBe(true);
  expect(inventory.fonts.every((font) => !font.canonicalPath.startsWith("public/"))).toBe(true);
  expect(sentences).toHaveLength(10);
  expect(sentences.every((sentence) => !/[\u0d80-\u0dff]/u.test(sentence.drawingText))).toBe(true);

  const sheets = chunks(inventory.fonts, 20);
  expect(sheets).toHaveLength(inventory.counts.sheetCount);
  fs.mkdirSync(OUTPUT_DIRECTORY, { recursive: true });
  const browserLoadResults: Array<{
    canonicalPath: string;
    sha256: string;
    loaded: boolean;
  }> = [];

  for (const [sheetIndex, fonts] of sheets.entries()) {
    const families = fonts.map((font, fontIndex) => `Stage2e_${sheetIndex}_${fontIndex}_${font.sha256.slice(0, 8)}`);
    const faces = fonts.map((font, fontIndex) => fontFace(font, families[fontIndex])).join("\n");
    const rows = fonts
      .map((font, fontIndex) => {
        const samples = sentences
          .map(
            (sentence) =>
              `<div class="sample"><b>${sentence.id}</b><span>${escapeHtml(sentence.drawingText)}</span></div>`,
          )
          .join("");
        const aliases = font.aliases.length > 1 ? ` · ${font.aliases.length} exact aliases` : "";
        const flag =
          font.ownerQuickCheck === "likely-incompatible"
            ? '<strong class="flag">LIKELY INCOMPATIBLE · owner quick-check</strong>'
            : "";
        return `<article class="font-row" data-family="${families[fontIndex]}" data-load-status="pending">
          <div class="samples" style="font-family:'${families[fontIndex]}'">${samples}</div>
          <footer><span>${escapeHtml(font.displayName)}${aliases}</span><span>${font.coverage.present}/${font.coverage.required} cmap keys (${font.coverage.percent}%)</span>${flag}</footer>
        </article>`;
      })
      .join("\n");

    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
      ${faces}
      *{box-sizing:border-box}html,body{margin:0;background:#171310;color:#f7efe5;font-family:Arial,sans-serif}
      main{width:1600px;padding:28px 32px}.sheet-head{display:flex;justify-content:space-between;align-items:end;border-bottom:2px solid #c77d45;padding-bottom:14px;margin-bottom:16px}
      h1{font-size:25px;margin:0}.sheet-head p{margin:0;color:#cfc4b8;font-size:14px}.font-row{border:1px solid #5c5047;border-radius:9px;margin:0 0 12px;overflow:hidden;background:#211b17}
      .samples{display:grid;grid-template-columns:1fr 1fr;gap:0 22px;padding:12px 16px 8px;font-size:22px;line-height:1.45;color:#fff}
      .sample{display:grid;grid-template-columns:24px 1fr;min-width:0;white-space:nowrap;overflow:hidden}.sample b{font:600 11px Arial,sans-serif;color:#c77d45;padding-top:7px}.sample span{overflow:hidden;text-overflow:clip}.font-row[data-load-status="failed"]{border-color:#e0a258}.font-row[data-load-status="failed"] .samples{font-family:Arial,sans-serif!important;opacity:.58}
      footer{display:flex;gap:18px;align-items:center;border-top:1px solid #4b4038;padding:7px 16px;font-size:12px;color:#d8cdc1;background:#1b1613}footer span:first-child{font-weight:700;color:#fff}.flag{margin-left:auto;color:#ffd09b;letter-spacing:.04em}
    </style></head><body><main>
      <header class="sheet-head"><div><h1>CaptionDeck Stage 2E legacy-font QA · sheet ${sheetIndex + 1}/${sheets.length}</h1><p>Ten Sinhala golden sentences · FM mapping v${inventory.mappingVersion} · cmap presence is not visual approval</p></div><p>${fonts.length} distinct binaries</p></header>
      ${rows}
    </main></body></html>`);

    const loadStatuses = await page.evaluate(async (fontFamilies) => {
      return Promise.all(
        fontFamilies.map(async (family) => {
          try {
            await document.fonts.load(`400 22px "${family}"`);
            return document.fonts.check(`400 22px "${family}"`);
          } catch {
            return false;
          }
        }),
      );
    }, families);
    await page.locator(".font-row").evaluateAll((rows, statuses) => {
      rows.forEach((row, index) => {
        const loaded = statuses[index] === true;
        row.setAttribute("data-load-status", loaded ? "loaded" : "failed");
        if (!loaded) {
          const footer = row.querySelector("footer");
          const warning = document.createElement("strong");
          warning.className = "flag";
          warning.textContent = "BROWSER FONT LOAD FAILED · fallback shown";
          footer?.append(warning);
        }
      });
    }, loadStatuses);
    browserLoadResults.push(
      ...fonts.map((font, index) => ({
        canonicalPath: font.canonicalPath,
        sha256: font.sha256,
        loaded: loadStatuses[index] === true,
      })),
    );
    await page.evaluate(() => document.fonts.ready);

    const outputPath = path.join(
      OUTPUT_DIRECTORY,
      `legacy-font-qa-sheet-${String(sheetIndex + 1).padStart(2, "0")}.png`,
    );
    await page.locator("main").screenshot({ path: outputPath, animations: "disabled", caret: "hide" });
    expect(fs.statSync(outputPath).size).toBeGreaterThan(50_000);
  }

  expect(browserLoadResults).toHaveLength(inventory.counts.qaDistinctHashes);
  fs.writeFileSync(
    path.join(OUTPUT_DIRECTORY, "browser-load-results.json"),
    `${JSON.stringify({ chromium: browserLoadResults }, null, 2)}\n`,
    "utf8",
  );
});
