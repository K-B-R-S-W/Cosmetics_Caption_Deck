#!/usr/bin/env node
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildInventory, renderEvidence, serializeInventory } from "./core.mjs";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const rootDirectory = path.resolve(scriptDirectory, "../..");
const inventory = await buildInventory({
  rootDirectory,
  fontsDirectory: path.join(rootDirectory, "Test", "Fonts"),
  mappingSourcePath: path.join(rootDirectory, "Test", "fm_font_test.html"),
});

const jsonPath = path.join(rootDirectory, "data", "fonts", "legacy-font-inventory.json");
const evidencePath = path.join(rootDirectory, "Test", "evidence", "phase3a_font_inventory.md");
await Promise.all([
  mkdir(path.dirname(jsonPath), { recursive: true }),
  mkdir(path.dirname(evidencePath), { recursive: true }),
]);
await Promise.all([
  writeFile(jsonPath, serializeInventory(inventory), "utf8"),
  writeFile(evidencePath, renderEvidence(inventory), "utf8"),
]);

console.log(`Font inventory: ${inventory.counts.actual.files} files, ${inventory.counts.actual.distinctHashes} hashes, ${inventory.counts.actual.proposedDesignFamilies} proposed design families, ${inventory.counts.actual.testPickerEntries} picker entries.`);
console.log(`Wrote ${path.relative(rootDirectory, jsonPath)} and ${path.relative(rootDirectory, evidencePath)}.`);
