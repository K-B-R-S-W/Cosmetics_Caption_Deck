import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import catalog from "../../data/fonts/stage2d-font-inventory.json";
// The inventory utility is intentionally Node-only and is not bundled by the app.
import { readCmapCodePoints } from "./core.mjs";

const SHAPING_SAMPLES = [
  "ක්‍රියාත්මකව",
  "පාර්ලිමේන්තුව",
  "ප්‍රශ්නයක්",
  "ශ්‍රී ලංකා",
  "ඵලදායී",
  "ඥානය",
  "කෞතුකාගාරය",
  "අවුරුද්දේ",
].join("");

describe("Stage 2D font catalog", () => {
  it("contains every requested English family in its reviewed category", () => {
    expect(catalog.english).toHaveLength(41);
    expect(new Set(catalog.english.map((font) => font.id)).size).toBe(41);
    expect(new Set(catalog.english.map((font) => font.category))).toEqual(new Set([
      "clean-sans", "display", "script", "serif", "fun-pop",
    ]));
  });

  it("contains 29 owner binaries plus the two official Sinhala families", () => {
    expect(catalog.sinhala).toHaveLength(30);
    expect(catalog.sinhala.flatMap((font) => font.faces)).toHaveLength(31);
    expect(catalog.sinhala.some((font) => /nirmala/iu.test(font.name))).toBe(false);
    expect(catalog.sinhala.filter((font) => font.source.includes("Fontsource")).map((font) => font.id))
      .toEqual(["noto-serif-sinhala", "gemunu-libre"]);
    const hash = (file: string) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
    const sourceHashes = fs.readdirSync("Test/Fonts/UnicodeSinhala")
      .filter((file) => /\.(?:ttf|otf)$/iu.test(file))
      .map((file) => hash(path.join("Test/Fonts/UnicodeSinhala", file))).sort();
    const copiedHashes = catalog.sinhala
      .filter((font) => font.sourceUrl === "Test/Fonts/UnicodeSinhala/")
      .flatMap((font) => font.faces.map((face) => face.sha256)).sort();
    expect(copiedHashes).toEqual(sourceHashes);
  });

  it("finds every required shaping code point in every owner-supplied Unicode cmap", () => {
    const required = [...new Set([...SHAPING_SAMPLES]
      .filter((character) => /[\u0D80-\u0DFF\u200D]/u.test(character))
      .map((character) => character.codePointAt(0)!))];
    const ownerFaces = catalog.sinhala
      .filter((font) => font.sourceUrl === "Test/Fonts/UnicodeSinhala/")
      .flatMap((font) => font.faces);
    expect(ownerFaces).toHaveLength(29);
    for (const face of ownerFaces) {
      const bytes = fs.readFileSync(path.join("public", face.assetPath));
      const cmap = readCmapCodePoints(bytes) as Set<number>;
      // ZWJ is a shaping control and is not expected to have a visible glyph.
      const missing = required.filter((codePoint) => codePoint !== 0x200d && !cmap.has(codePoint));
      expect(missing, `${face.assetPath} has missing shaping code points`).toEqual([]);
    }
  });

  it("marks Atlas-Chirani decorative and records both owner-suspect long-vowel families", () => {
    expect(catalog.sinhala.find((font) => font.id === "atlas-chirani")?.decorative).toBe(true);
    expect(catalog.sinhala.filter((font) => font.knownIssue).map((font) => font.id).sort())
      .toEqual(["af-sigiri", "afsandarenu"]);
  });
});
