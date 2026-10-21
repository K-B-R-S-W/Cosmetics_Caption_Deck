import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildInventory,
  computeCoverage,
  groupDuplicateHashes,
  LICENSE_CONFIRMATION_PATH,
  LICENSE_RECORD,
  parseCoverageRequirements,
  proposeDesignFamily,
  readCmapCodePoints,
  readFontNames,
  serializeInventory,
} from "../scripts/font-inventory/core.mjs";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

function uint16(value: number) {
  const buffer = Buffer.alloc(2);
  buffer.writeUInt16BE(value);
  return buffer;
}

function uint32(value: number) {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32BE(value);
  return buffer;
}

function buildNameTable(family: string, style: string) {
  const values = [family, style].map((value) => Buffer.from(value, "utf16le").swap16());
  const headerSize = 6 + values.length * 12;
  const records = values.map((value, index) =>
    Buffer.concat([
      uint16(3),
      uint16(1),
      uint16(0x0409),
      uint16(index + 1),
      uint16(value.length),
      uint16(values.slice(0, index).reduce((sum, item) => sum + item.length, 0)),
    ]),
  );
  return Buffer.concat([uint16(0), uint16(values.length), uint16(headerSize), ...records, ...values]);
}

function buildCmapTable(keys: string[]) {
  const glyphs = Buffer.alloc(256);
  keys.forEach((key, index) => {
    const codePoint = key.codePointAt(0) ?? 0;
    if (codePoint < 256) glyphs[codePoint] = index + 1;
  });
  const format0 = Buffer.concat([uint16(0), uint16(262), uint16(0), glyphs]);
  return Buffer.concat([uint16(0), uint16(1), uint16(3), uint16(1), uint32(12), format0]);
}

function buildTinyFont(family: string, style: string, keys: string[]) {
  const tables = [
    { tag: "cmap", bytes: buildCmapTable(keys) },
    { tag: "name", bytes: buildNameTable(family, style) },
  ];
  const directorySize = 12 + tables.length * 16;
  let nextOffset = directorySize;
  const records: Buffer[] = [];
  const payloads: Buffer[] = [];
  for (const table of tables) {
    const padding = (4 - (table.bytes.length % 4)) % 4;
    records.push(
      Buffer.concat([
        Buffer.from(table.tag, "ascii"),
        uint32(0),
        uint32(nextOffset),
        uint32(table.bytes.length),
      ]),
    );
    payloads.push(table.bytes, Buffer.alloc(padding));
    nextOffset += table.bytes.length + padding;
  }
  return Buffer.concat([
    uint32(0x00010000),
    uint16(tables.length),
    uint16(0),
    uint16(0),
    uint16(0),
    ...records,
    ...payloads,
  ]);
}

const mappingSource = `
  const FONTS=[{"name":"FMTiny"},{"name":"4u-Tiny"}];
  const CONS={'ක':'l','ර':'r'};
  const IND={'අ':'w','ආ':'wd'};
  const SIGN={'ා':'d','්':'a'};
  const PRE={'ෙ':['f',''],'ෝ':['f','da']};
  const samples=[['Hard cases','රු කා']];
`;

describe("font inventory tooling", () => {
  it("reads deterministic metadata and cmap coverage from two tiny font fixtures", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "captiondeck-font-inventory-"));
    temporaryDirectories.push(root);
    const fontsDirectory = path.join(root, "Test", "Fonts");
    const mappingPath = path.join(root, "Test", "fm_font_test.html");
    await mkdir(fontsDirectory, { recursive: true });
    await writeFile(mappingPath, mappingSource, "utf8");
    const alpha = buildTinyFont("Tiny Alpha", "Regular", [..."lrwdaf%H¾ï012.,"]);
    const beta = buildTinyFont("Tiny Beta", "Bold", [..."lrf"]);
    await writeFile(path.join(fontsDirectory, "FM-Tiny Alpha.ttf"), alpha);
    await writeFile(path.join(fontsDirectory, "4u-Tiny Beta.ttf"), beta);

    expect(readFontNames(alpha)).toEqual({ family: "Tiny Alpha", style: "Regular" });
    expect(readCmapCodePoints(alpha)).toContain("ï".codePointAt(0));

    const first = await buildInventory({ rootDirectory: root, fontsDirectory, mappingSourcePath: mappingPath });
    const second = await buildInventory({ rootDirectory: root, fontsDirectory, mappingSourcePath: mappingPath });

    expect(serializeInventory(first)).toBe(serializeInventory(second));
    expect(first.fonts.map((font: { embeddedNames: unknown }) => font.embeddedNames)).toEqual([
      { family: "Tiny Beta", style: "Bold" },
      { family: "Tiny Alpha", style: "Regular" },
    ]);
    expect(first.fonts[1].coverage.consonants).toMatchObject({ present: 2, required: 2 });
    expect(first.fonts[1].cmapPrintableKeys).toContain("ï");
    expect(first.licensing).toEqual({
      record: LICENSE_RECORD,
      writtenConfirmationPath: LICENSE_CONFIRMATION_PATH,
      writtenConfirmationPresent: false,
    });
  });

  it("groups exact duplicate hashes without conflating aliases", () => {
    expect(
      groupDuplicateHashes([
        { path: "one.ttf", sha256: "aaa" },
        { path: "alias.ttf", sha256: "aaa" },
        { path: "two.ttf", sha256: "bbb" },
      ]),
    ).toEqual([{ sha256: "aaa", paths: ["alias.ttf", "one.ttf"] }]);
  });

  it("uses the proposed family grouping for known filename aliases", () => {
    expect(proposeDesignFamily("FM-DeranaX.TTF")).toBe("Derana");
    expect(proposeDesignFamily("4u-Malith.ttf")).toBe("Malithi");
  });

  it("computes every matrix category from the mapping source at FM key level", () => {
    const requirements = parseCoverageRequirements(mappingSource);
    const coverage = computeCoverage(new Set([..."lrwdaf%H¾ï012.,"].map((key) => key.codePointAt(0)!)), requirements);

    expect(Object.keys(coverage)).toEqual([
      "consonants",
      "independentVowels",
      "vowelSignsAndKombuva",
      "rakaransayaYansayaReph",
      "conjuncts",
      "hardCases",
      "digits",
      "punctuation",
    ]);
    expect(coverage.consonants).toMatchObject({ present: 2, required: 2 });
    expect(coverage.rakaransayaYansayaReph.keys).toEqual([
      { key: "%", codePoint: "U+0025", present: true },
      { key: "H", codePoint: "U+0048", present: true },
      { key: "¾", codePoint: "U+00BE", present: true },
    ]);
    expect(coverage.conjuncts.keys.find((entry) => entry.key === "ï")?.present).toBe(true);
    expect(coverage.digits).toMatchObject({ present: 3, required: 10 });
  });
});
