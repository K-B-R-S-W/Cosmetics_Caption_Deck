import { readFile } from "node:fs/promises";
import path from "node:path";

import { readCmapCodePoints } from "./core.mjs";

export const STAGE2E_QA_SCHEMA_VERSION = 1;
export const STAGE2E_SHEET_SIZE = 20;

const OWNER_LIKELY_INCOMPATIBLE = Object.freeze([
  /(?:^|[/_-])wije4/i,
  /(?:^|[/_-])wije5/i,
  /(?:^|[/_-])wije6/i,
  /(?:^|[/_-])wije7/i,
  /(?:^|[/_-])wije8/i,
  /(?:^|[/_-])aloka(?:\.|$)/i,
  /(?:^|[/_-])hsomananda(?:\.|$)/i,
]);

function objectBody(source, name) {
  const marker = `export const ${name} = Object.freeze({`;
  const start = source.indexOf(marker);
  if (start < 0) throw new Error(`MAPPING_${name}_NOT_FOUND`);
  const bodyStart = start + marker.length;
  const end = source.indexOf("} satisfies", bodyStart);
  if (end < 0) throw new Error(`MAPPING_${name}_END_NOT_FOUND`);
  return source.slice(bodyStart, end);
}

function decodeLiteral(value) {
  return JSON.parse(`"${value}"`);
}

function valuesFromObject(source, name) {
  return [...objectBody(source, name).matchAll(/:\s*"((?:\\.|[^"\\])*)"/gu)].map((match) =>
    decodeLiteral(match[1]),
  );
}

function valuesFromPre(source) {
  return [...objectBody(source, "PRE").matchAll(
    /:\s*\["((?:\\.|[^"\\])*)",\s*"((?:\\.|[^"\\])*)"\]/gu,
  )].flatMap((match) => [decodeLiteral(match[1]), decodeLiteral(match[2])]);
}

export function parseCurrentMappingKeys(source) {
  const drawingStrings = [
    ...valuesFromObject(source, "CONS"),
    ...valuesFromObject(source, "IND"),
    ...valuesFromObject(source, "SIGN"),
    ...valuesFromPre(source),
    ...valuesFromObject(source, "approvedPrejoined"),
    ...valuesFromObject(source, "approvedConsonantSigns"),
    "%",
    "H",
    "¾",
    "x",
    "#",
  ];

  return [...new Set(drawingStrings.flatMap((value) => [...value]))].sort(
    (left, right) => (left.codePointAt(0) ?? 0) - (right.codePointAt(0) ?? 0),
  );
}

export function isOwnerLikelyIncompatible(paths) {
  return paths.some((fontPath) => OWNER_LIKELY_INCOMPATIBLE.some((pattern) => pattern.test(fontPath)));
}

export function selectQaFiles(fonts) {
  return fonts.filter(
    (font) =>
      !font.path.includes("/UnicodeSinhala/") &&
      (font.releaseStatus === "hidden-pending-qa" || font.path.includes("/Legacy-other/")),
  );
}

export function groupQaFilesByHash(fonts) {
  const groups = new Map();
  for (const font of [...fonts].sort((left, right) => left.path.localeCompare(right.path))) {
    const group = groups.get(font.sha256) ?? [];
    group.push(font);
    groups.set(font.sha256, group);
  }
  return [...groups.entries()]
    .map(([sha256, aliases]) => ({
      sha256,
      canonical: aliases[0],
      aliases,
    }))
    .sort((left, right) => left.canonical.path.localeCompare(right.canonical.path));
}

export function computeMappingCoverage(codePoints, requiredKeys) {
  const presentKeys = requiredKeys.filter((key) => codePoints.has(key.codePointAt(0)));
  const missingKeys = requiredKeys.filter((key) => !codePoints.has(key.codePointAt(0)));
  return {
    present: presentKeys.length,
    required: requiredKeys.length,
    percent: Number(((presentKeys.length / requiredKeys.length) * 100).toFixed(1)),
    missingKeys,
  };
}

export function chunkQaFonts(fonts, size = STAGE2E_SHEET_SIZE) {
  if (!Number.isInteger(size) || size < 1) throw new Error("INVALID_SHEET_SIZE");
  const chunks = [];
  for (let index = 0; index < fonts.length; index += size) {
    chunks.push(fonts.slice(index, index + size));
  }
  return chunks;
}

export async function buildStage2eQaInventory({ rootDirectory, fullInventory, mappingSource }) {
  const requiredKeys = parseCurrentMappingKeys(mappingSource);
  const selectedFiles = selectQaFiles(fullInventory.fonts);
  const grouped = groupQaFilesByHash(selectedFiles);
  const fonts = [];

  for (const group of grouped) {
    const buffer = await readFile(path.join(rootDirectory, group.canonical.path));
    const paths = group.aliases.map((font) => font.path);
    fonts.push({
      displayName: group.canonical.proposedDesignFamily,
      canonicalPath: group.canonical.path,
      aliases: paths,
      sha256: group.sha256,
      sizeBytes: group.canonical.sizeBytes,
      embeddedNames: group.canonical.embeddedNames,
      encoding: group.canonical.encoding,
      releaseStatus: "ready-for-owner-qa",
      ownerQuickCheck: isOwnerLikelyIncompatible(paths) ? "likely-incompatible" : "not-flagged",
      coverage: computeMappingCoverage(readCmapCodePoints(buffer), requiredKeys),
      licensing: group.canonical.licensing,
    });
  }

  return {
    schemaVersion: STAGE2E_QA_SCHEMA_VERSION,
    generatedBy: "scripts/font-inventory/stage2e-qa.mjs",
    sourceRoot: "Test/Fonts",
    mappingSource: "lib/legacyFonts/mappingData.ts",
    mappingVersion: Number(mappingSource.match(/LEGACY_MAPPING_VERSION\s*=\s*(\d+)/u)?.[1] ?? 0),
    coverageMeaning:
      "Cmap presence for every unique code point emitted by the current FM mapping. Presence is not visual approval and does not prove that the glyph is compatible.",
    selectionRule:
      "Every hidden-pending-qa legacy font plus every Legacy-other file; excluded decorative or incomplete binaries stay excluded.",
    counts: {
      allFilesScanned: fullInventory.fonts.length,
      allDistinctHashes: new Set(fullInventory.fonts.map((font) => font.sha256)).size,
      legacyFilesScanned: fullInventory.fonts.filter((font) => !font.path.includes("/UnicodeSinhala/")).length,
      qaPaths: selectedFiles.length,
      qaDistinctHashes: fonts.length,
      sheetCount: chunkQaFonts(fonts).length,
      requiredMappingKeys: requiredKeys.length,
    },
    requiredMappingKeys: requiredKeys.map((key) => ({
      key,
      codePoint: `U+${key.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}`,
    })),
    duplicateHashes: fullInventory.duplicateHashes,
    excluded: fullInventory.fonts
      .filter((font) => font.releaseStatus === "excluded")
      .map((font) => ({ path: font.path, sha256: font.sha256 })),
    fonts,
  };
}

export function serializeStage2eQaInventory(inventory) {
  return `${JSON.stringify(inventory, null, 2)}\n`;
}

function escapeCell(value) {
  return String(value).replaceAll("|", "\\|").replaceAll("\n", " ");
}

export function renderStage2eQaEvidence(inventory) {
  const flagged = inventory.fonts.filter((font) => font.ownerQuickCheck === "likely-incompatible");
  const rows = inventory.fonts.map(
    (font) =>
      `| ${escapeCell(font.displayName)} | \`${font.canonicalPath}\` | ${font.aliases.length} | ${font.coverage.present}/${font.coverage.required} (${font.coverage.percent}%) | ${font.ownerQuickCheck} | ready for owner QA |`,
  );
  const duplicates = inventory.duplicateHashes
    .filter((group) => group.paths.some((fontPath) => !fontPath.includes("/UnicodeSinhala/")))
    .map((group) => `- \`${group.sha256}\`: ${group.paths.map((fontPath) => `\`${fontPath}\``).join(", ")}`);

  return `# Phase 3.6 Stage 2E legacy-font QA inventory\n\n` +
    `Generated from all local files under \`${inventory.sourceRoot}/**\` using mapping version ${inventory.mappingVersion}. This is analysis and owner-review evidence only. No font in this report is enabled or bundled into the application. Caption documents remain Unicode; the FM strings exist only in the offline contact-sheet test.\n\n` +
    `## Counts\n\n` +
    `- Existing inventory pass: ${inventory.counts.allFilesScanned} files / ${inventory.counts.allDistinctHashes} distinct hashes across legacy and Unicode folders.\n` +
    `- Legacy files: ${inventory.counts.legacyFilesScanned}.\n` +
    `- Stage 2E QA pool: ${inventory.counts.qaPaths} paths / ${inventory.counts.qaDistinctHashes} distinct binaries.\n` +
    `- Contact sheets: ${inventory.counts.sheetCount}, with about ${STAGE2E_SHEET_SIZE} distinct binaries per sheet.\n` +
    `- Current mapping coverage denominator: ${inventory.counts.requiredMappingKeys} unique key code points.\n\n` +
    `Coverage means only that a required key maps to a non-zero cmap glyph. It does not prove that the glyph is the right Sinhala shape. Visual owner QA remains required for every binary.\n\n` +
    `## Owner quick-check flags\n\n` +
    `The owner reported that Wije 4, Wije 5, Wije 6, Wije 7, Wije 8, Aloka and H. Somananda had under 80% coverage in the owner's Latin-1 quick check. These ${flagged.length} rows are therefore marked **likely-incompatible** on the contact sheets regardless of the cmap-only percentage below. A higher cmap percentage does not overrule the visual/owner flag because cmap presence can include wrong or unusable glyphs.\n\n` +
    `## Exact duplicate binaries\n\n${duplicates.join("\n")}\n\n` +
    `Each duplicate hash is rendered once. Every alias remains listed in the machine-readable inventory.\n\n` +
    `## Exclusions retained\n\n` +
    `${inventory.excluded.map((font) => `- \`${font.path}\``).join("\n")}\n\n` +
    `These decorative or known-incomplete binaries remain excluded and are not on the Stage 2E sheets unless the owner overrides one by name.\n\n` +
    `## Per-binary current-mapping coverage\n\n` +
    `| Font | Canonical file | Alias paths | Cmap keys | Owner quick-check | Status |\n|---|---|---:|---:|---|---|\n${rows.join("\n")}\n\n` +
    `## Owner action\n\n` +
    `Review the seven generated contact sheets in \`Test/evidence/phase3_6-legacy-font-qa/\` and approve usable fonts by name. Until then every row remains **ready for owner QA**, hidden from all application pickers, and unbundled from \`public/\`.\n`;
}
