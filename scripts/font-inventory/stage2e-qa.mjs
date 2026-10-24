#!/usr/bin/env node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { buildInventory } from "./core.mjs";
import {
  buildStage2eQaInventory,
  renderStage2eQaEvidence,
  serializeStage2eQaInventory,
} from "./stage2e-qa-core.mjs";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const rootDirectory = path.resolve(scriptDirectory, "../..");
const mappingPath = path.join(rootDirectory, "lib", "legacyFonts", "mappingData.ts");

// Run the existing inventory over the newly expanded Test/Fonts tree first.
const fullInventory = await buildInventory({
  rootDirectory,
  fontsDirectory: path.join(rootDirectory, "Test", "Fonts"),
  mappingSourcePath: path.join(rootDirectory, "Test", "fm_font_test.html"),
});
const mappingSource = await readFile(mappingPath, "utf8");
const inventory = await buildStage2eQaInventory({ rootDirectory, fullInventory, mappingSource });

const jsonPath = path.join(rootDirectory, "data", "fonts", "legacy-font-qa-inventory.json");
const evidencePath = path.join(rootDirectory, "Test", "evidence", "phase3_6_legacy_font_qa.md");
await Promise.all([
  mkdir(path.dirname(jsonPath), { recursive: true }),
  mkdir(path.dirname(evidencePath), { recursive: true }),
]);
await Promise.all([
  writeFile(jsonPath, serializeStage2eQaInventory(inventory), "utf8"),
  writeFile(evidencePath, renderStage2eQaEvidence(inventory), "utf8"),
]);

console.log(
  `Stage 2E QA inventory: ${inventory.counts.qaPaths} paths, ${inventory.counts.qaDistinctHashes} distinct binaries, ${inventory.counts.sheetCount} sheets.`,
);
console.log(`Wrote ${path.relative(rootDirectory, jsonPath)} and ${path.relative(rootDirectory, evidencePath)}.`);
