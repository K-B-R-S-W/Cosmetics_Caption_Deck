#!/usr/bin/env node
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const rootDirectory = path.resolve(scriptDirectory, "../..");
const qaInventory = JSON.parse(
  await readFile(path.join(rootDirectory, "data/fonts/legacy-font-qa-inventory.json"), "utf8"),
);
const browserResults = JSON.parse(
  await readFile(
    path.join(rootDirectory, "Test/evidence/phase3_6-legacy-font-qa/browser-load-results.json"),
    "utf8",
  ),
).chromium;
const rejectedHashes = new Set(
  browserResults.filter((entry) => !entry.loaded).map((entry) => entry.sha256),
);
const ownerRejectedFileNames = new Set([
  "Aloka.ttf",
  "HSomananda.ttf",
  "wije4squarebold.ttf",
  "wije5squarethinletters.ttf",
  "wije6samethicknesstallround.ttf",
  "wije7samethintall.ttf",
  "wije8stylisticthicktall.ttf",
]);
const ownerRejectedHashes = new Set(
  qaInventory.fonts
    .filter((font) => font.aliases.some((alias) => ownerRejectedFileNames.has(path.basename(alias))))
    .map((font) => font.sha256),
);

function slug(value) {
  return value
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .toLocaleLowerCase("en-US") || "unnamed";
}

function packFor(fontPath) {
  if (fontPath.includes("/FM-Fonts/")) return "fm";
  if (fontPath.includes("/4u-Fonts pack/")) return "4u";
  return "other";
}

const enabled = qaInventory.fonts
  .filter((font) => !rejectedHashes.has(font.sha256) && !ownerRejectedHashes.has(font.sha256))
  .map((font) => {
    const pack = packFor(font.canonicalPath);
    const id = `legacy-${pack}-${slug(font.displayName)}-${font.sha256.slice(0, 8)}`;
    const extension = path.extname(font.canonicalPath).toLocaleLowerCase("en-US") || ".ttf";
    return {
      id,
      name: font.displayName,
      family: `CaptionDeck Legacy ${font.sha256.slice(0, 12)}`,
      assetPath: `/fonts/legacy/${id}${extension}`,
      sourcePath: font.canonicalPath,
      aliases: font.aliases,
      sourceFileName: path.basename(font.canonicalPath),
      sha256: font.sha256,
      sizeBytes: font.sizeBytes,
      pack,
      category: `legacy-${pack}`,
      encoding: "fm",
      loadPolicy: "on-selection",
      weights: [400],
      italic: false,
      reviewStatus: "approved",
      ownerApproval: {
        date: "2026-10-25",
        note: "owner-stated: tested, all work",
      },
      coverage: font.coverage,
      availableLegacyKeys: qaInventory.requiredMappingKeys
        .map((entry) => entry.key)
        .filter((key) => !font.coverage.missingKeys.includes(key)),
      license: "Team permission confirmed 2026-10-03",
      licensePath: "Test/evidence/font-licensing/2026-10-03-team-permission.md",
    };
  })
  .sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id));

const outputDirectory = path.join(rootDirectory, "public/fonts/legacy");
await rm(outputDirectory, { recursive: true, force: true });
await mkdir(outputDirectory, { recursive: true });
for (const font of enabled) {
  await copyFile(
    path.join(rootDirectory, font.sourcePath),
    path.join(rootDirectory, "public", font.assetPath),
  );
}

const hidden = qaInventory.fonts
  .filter((font) => rejectedHashes.has(font.sha256))
  .map((font) => ({
    id: `legacy-${packFor(font.canonicalPath)}-${slug(font.displayName)}-${font.sha256.slice(0, 8)}`,
    name: font.displayName,
    sourcePath: font.canonicalPath,
    aliases: font.aliases,
    sha256: font.sha256,
    sizeBytes: font.sizeBytes,
    reviewStatus: "owner-pending",
    hiddenReason: "Chromium rejected the binary during the Stage 2E FontFace contact-sheet run.",
  }));

const rejected = qaInventory.fonts
  .filter((font) => ownerRejectedHashes.has(font.sha256))
  .map((font) => ({
    id: `legacy-${packFor(font.canonicalPath)}-${slug(font.displayName)}-${font.sha256.slice(0, 8)}`,
    name: font.displayName,
    sourcePath: font.canonicalPath,
    aliases: font.aliases,
    sha256: font.sha256,
    sizeBytes: font.sizeBytes,
    reviewStatus: "rejected",
    rejectionReason: "Owner found missing keys; the app falls back to Noto Sans Sinhala for ර් and දි.",
  }));

const output = {
  schemaVersion: 1,
  generatedBy: "scripts/font-inventory/bundle-stage2e.mjs",
  mappingVersion: qaInventory.mappingVersion,
  license: {
    record: "Team permission confirmed 2026-10-03 for FM, 4u, and Legacy-other (owner-stated)",
    path: "Test/evidence/font-licensing/2026-10-03-team-permission.md",
  },
  counts: {
    enabledDistinctBinaries: enabled.length,
    hiddenBrowserRejected: hidden.length,
    rejectedByOwner: rejected.length,
    enabledBytes: enabled.reduce((sum, font) => sum + font.sizeBytes, 0),
  },
  enabled,
  hidden,
  rejected,
};

await writeFile(
  path.join(rootDirectory, "data/fonts/legacy-font-bundled-inventory.json"),
  `${JSON.stringify(output, null, 2)}\n`,
  "utf8",
);

console.log(
  `Bundled ${output.counts.enabledDistinctBinaries} distinct legacy binaries (${output.counts.enabledBytes} bytes); kept ${hidden.length} browser-rejected binaries hidden and ${rejected.length} owner-rejected binaries unbundled.`,
);
