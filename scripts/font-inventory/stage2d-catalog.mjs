#!/usr/bin/env node
import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { readFontNames } from "./core.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const hash = (buffer) => createHash("sha256").update(buffer).digest("hex");
const publicPath = (file) => `/${path.relative(path.join(root, "public"), file).replaceAll("\\", "/")}`;
const slug = (value) => value.normalize("NFC").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const categories = new Map(Object.entries({
  "clean-sans": ["montserrat", "poppins", "roboto", "open-sans", "lato", "nunito", "raleway", "dm-sans", "outfit", "plus-jakarta-sans", "work-sans"],
  "display": ["bebas-neue", "oswald", "anton", "archivo-black", "league-spartan", "barlow-condensed", "fjalla-one", "russo-one"],
  "script": ["pacifico", "lobster", "great-vibes", "dancing-script", "caveat", "satisfy", "sacramento", "kaushan-script", "permanent-marker"],
  "serif": ["playfair-display", "merriweather", "lora", "dm-serif-display", "abril-fatface", "cormorant-garamond"],
  "fun-pop": ["bangers", "fredoka", "baloo-2", "luckiest-guy", "paytone-one", "chewy", "righteous"],
}).flatMap(([category, ids]) => ids.map((id) => [id, category])));

const fontsourceRaw = (await readFile(path.join(root, "scratch/stage2d-fontsource-manifest.json"), "utf8"))
  .replace(/^\uFEFF/u, "");
const fontsource = JSON.parse(fontsourceRaw);
const fontsourceEntries = [];
for (const item of fontsource) {
  const faces = [];
  for (const face of item.files) {
    const file = path.join(root, "public", face.path.replace(/^\/fonts\//u, "fonts/"));
    const buffer = await readFile(file);
    faces.push({ assetPath: face.path, sha256: hash(buffer), sizeBytes: buffer.byteLength, weights: face.weights });
  }
  fontsourceEntries.push({
    id: item.id,
    name: item.name,
    family: `CaptionDeck ${item.name}`,
    category: item.kind === "english" ? categories.get(item.id) : "unicode-sinhala",
    faces,
    weights: [...new Set(faces.flatMap((face) => face.weights))].sort(),
    italic: false,
    source: `${item.package} via Fontsource`,
    sourceUrl: `https://fontsource.org/fonts/${item.id}`,
    version: item.version,
    license: "SIL Open Font License 1.1",
    licensePath: item.licensePath,
    verificationStatus: "verified-package",
  });
}

const ownerRoot = path.join(root, "public/fonts/sinhala/owner");
const ownerFiles = await readdir(ownerRoot, { withFileTypes: true });
const ownerGroups = new Map();
for (const file of ownerFiles.filter((entry) => entry.isFile()).sort((a, b) => a.name.localeCompare(b.name))) {
  const filePath = path.join(ownerRoot, file.name);
  const buffer = await readFile(filePath);
  const names = readFontNames(buffer);
  const name = names.family ?? path.basename(file.name, path.extname(file.name));
  const id = slug(name);
  const weight = /bold/iu.test(names.style ?? "") || /bold/iu.test(file.name) ? 700 : 400;
  const group = ownerGroups.get(id) ?? {
    id,
    name,
    family: `CaptionDeck ${name}`,
    category: "unicode-sinhala",
    faces: [],
    weights: [],
    italic: false,
    source: `Test/Fonts/UnicodeSinhala/${file.name}`,
    sourceUrl: "Test/Fonts/UnicodeSinhala/",
    version: "owner-supplied binary 2026-10-24",
    license: "Owner-stated permission 2026-10-24",
    licensePath: "Test/evidence/font-licensing/2026-10-24-unicode-sinhala-permission.md",
    verificationStatus: "cmap-covered; browser-review-required",
    decorative: /atlas[- ]chirani/iu.test(name),
    knownIssue: /^(?:AF Sigiri|AFSandarenu)$/iu.test(name)
      ? "Owner-supplied suspect: long-vowel visible-ink check required."
      : null,
  };
  group.faces.push({ assetPath: publicPath(filePath), sha256: hash(buffer), sizeBytes: buffer.byteLength, weights: [weight] });
  group.weights.push(weight);
  group.weights = [...new Set(group.weights)].sort();
  if (group.faces.length > 1) group.source = "Test/Fonts/UnicodeSinhala/UN-Abhaya regular and bold binaries";
  ownerGroups.set(id, group);
}

const catalog = {
  schemaVersion: 1,
  recordedDate: "2026-10-24",
  english: fontsourceEntries.filter((entry) => entry.category !== "unicode-sinhala"),
  sinhala: [
    ...fontsourceEntries.filter((entry) => entry.category === "unicode-sinhala"),
    ...[...ownerGroups.values()].sort((a, b) => a.name.localeCompare(b.name)),
  ],
};
await writeFile(
  path.join(root, "data/fonts/stage2d-font-inventory.json"),
  `${JSON.stringify(catalog, null, 2)}\n`,
  "utf8",
);
console.log(`Stage 2D catalog: ${catalog.english.length} English families and ${catalog.sinhala.length} Sinhala families.`);
