#!/usr/bin/env node
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readCmapCodePoints, readFontNames } from "./core.mjs";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, "../..");

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function printableLegacyKeys(codePoints) {
  return [...codePoints]
    .filter((codePoint) =>
      (codePoint >= 0x20 && codePoint <= 0x7e) || (codePoint >= 0xa0 && codePoint <= 0xff),
    )
    .sort((a, b) => a - b)
    .map((codePoint) => ({
      key: String.fromCodePoint(codePoint),
      codePoint: `U+${codePoint.toString(16).toUpperCase().padStart(4, "0")}`,
      label: codePoint === 0x20 ? "SPACE" : codePoint === 0xa0 ? "NBSP" : String.fromCodePoint(codePoint),
    }));
}

export function buildGlyphSheetHtml({ fontBuffer, sourcePath, family, style, sha256, keys }) {
  const cells = keys.map(({ key, codePoint, label }) => {
    const filter = `${key} ${label} ${codePoint}`.toLocaleLowerCase("en-US");
    return `<article class="glyph" data-filter="${escapeHtml(filter)}"><div class="drawn">${escapeHtml(key)}</div><strong>${escapeHtml(label)}</strong><code>${codePoint}</code></article>`;
  });
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>CaptionDeck glyph sheet — ${escapeHtml(path.basename(sourcePath))}</title>
<style>
@font-face{font-family:"InventoryFont";src:url(data:font/ttf;base64,${fontBuffer.toString("base64")}) format("truetype");font-display:block}
:root{color-scheme:light dark;font-family:system-ui,sans-serif;background:Canvas;color:CanvasText}
body{margin:0;padding:24px}header{max-width:900px;margin:0 auto 24px}h1{font-size:1.5rem;margin:0 0 8px}p{line-height:1.5;margin:4px 0}label{display:block;font-weight:700;margin-top:16px}input{box-sizing:border-box;width:100%;margin-top:6px;padding:10px;border:1px solid GrayText;border-radius:6px;background:Field;color:FieldText;font:inherit}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(132px,1fr));gap:10px;max-width:1200px;margin:0 auto}.glyph{min-height:150px;border:1px solid GrayText;border-radius:8px;padding:10px;display:grid;grid-template-rows:1fr auto auto;gap:5px;text-align:center;background:Canvas}.drawn{font-family:"InventoryFont";font-size:64px;line-height:1.25;overflow:hidden}.glyph code{font-family:ui-monospace,monospace}.hidden{display:none}
</style>
</head>
<body>
<header>
<h1>CaptionDeck offline glyph sheet</h1>
<p><strong>Source:</strong> <code>${escapeHtml(sourcePath)}</code></p>
<p><strong>SHA-256:</strong> <code>${sha256}</code></p>
<p><strong>Embedded metadata:</strong> ${escapeHtml(family ?? "unknown family")} / ${escapeHtml(style ?? "unknown style")}. Metadata is informational; path plus hash identify the binary.</p>
<p><strong>Coverage:</strong> ${keys.length} printable ASCII/Latin-1 cmap keys. Presence is not visual approval.</p>
<label for="filter">Filter by key or code point</label><input id="filter" type="search" autocomplete="off" placeholder="Example: U+00EF or ï">
</header>
<main class="grid" id="grid">${cells.join("")}</main>
<script>
const filter=document.getElementById("filter");
const cells=[...document.querySelectorAll(".glyph")];
filter.addEventListener("input",()=>{const query=filter.value.toLocaleLowerCase("en-US").trim();for(const cell of cells)cell.classList.toggle("hidden",query!==""&&!cell.dataset.filter.includes(query))});
</script>
</body>
</html>
`;
}

export async function generateGlyphSheet(fontPath, outputPath) {
  const absoluteFontPath = path.resolve(repositoryRoot, fontPath);
  const fontBuffer = await readFile(absoluteFontPath);
  const sha256 = createHash("sha256").update(fontBuffer).digest("hex");
  const metadata = readFontNames(fontBuffer);
  const keys = printableLegacyKeys(readCmapCodePoints(fontBuffer));
  const relativeSource = path.relative(repositoryRoot, absoluteFontPath).replaceAll("\\", "/");
  const target = outputPath
    ? path.resolve(repositoryRoot, outputPath)
    : path.join(
        repositoryRoot,
        "Test",
        "evidence",
        "glyph-sheets",
        `${path.basename(fontPath, path.extname(fontPath))}-${sha256.slice(0, 12)}.html`,
      );
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, buildGlyphSheetHtml({
    fontBuffer,
    sourcePath: relativeSource,
    family: metadata.family,
    style: metadata.style,
    sha256,
    keys,
  }), "utf8");
  return { outputPath: target, sourcePath: relativeSource, sha256, keyCount: keys.length };
}

async function main() {
  const [, , fontPath, outputPath] = process.argv;
  if (!fontPath) {
    console.error("Usage: node scripts/font-inventory/glyph-sheet.mjs <font-file> [output-html]");
    process.exitCode = 1;
    return;
  }
  const result = await generateGlyphSheet(fontPath, outputPath);
  console.log(`Glyph sheet: ${result.keyCount} printable keys from ${result.sourcePath}.`);
  console.log(`Wrote ${path.relative(repositoryRoot, result.outputPath).replaceAll("\\", "/")}.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
