import { readFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  chunkQaFonts,
  computeMappingCoverage,
  groupQaFilesByHash,
  isOwnerLikelyIncompatible,
  parseCurrentMappingKeys,
  selectQaFiles,
} from "../scripts/font-inventory/stage2e-qa-core.mjs";

type FontRecord = {
  path: string;
  sha256: string;
  releaseStatus: string;
};

const font = (pathValue: string, sha256: string, releaseStatus: string): FontRecord => ({
  path: pathValue,
  sha256,
  releaseStatus,
});

describe("Phase 3.6 Stage 2E legacy-font QA tooling", () => {
  it("derives deterministic coverage keys from the current mapping-v8 source", async () => {
    const source = await readFile(path.join(process.cwd(), "lib/legacyFonts/mappingData.ts"), "utf8");
    const first = parseCurrentMappingKeys(source);
    const second = parseCurrentMappingKeys(source);

    expect(first).toEqual(second);
    expect(source).toContain("LEGACY_MAPPING_VERSION = 8");
    expect(first).toEqual(expect.arrayContaining(["l", "B", "´", "Õ", "Ù", "â", "%", "H", "¾"]));
    expect(first).toHaveLength(126);
  });

  it("selects hidden legacy files and every Legacy-other file without selecting Unicode fonts", () => {
    const records = [
      font("Test/Fonts/FM-Fonts/hidden.ttf", "a", "hidden-pending-qa"),
      font("Test/Fonts/FM-Fonts/approved.ttf", "b", "production-candidate"),
      font("Test/Fonts/Legacy-other/owner.ttf", "c", "qa-only"),
      font("Test/Fonts/UnicodeSinhala/hidden.ttf", "d", "hidden-pending-qa"),
      font("Test/Fonts/4u-Fonts pack/excluded.ttf", "e", "excluded"),
    ];

    expect(selectQaFiles(records).map((entry) => entry.path)).toEqual([
      "Test/Fonts/FM-Fonts/hidden.ttf",
      "Test/Fonts/Legacy-other/owner.ttf",
    ]);
  });

  it("groups exact duplicates once while preserving every alias", () => {
    const groups = groupQaFilesByHash([
      font("z.ttf", "same", "hidden-pending-qa"),
      font("a.ttf", "same", "hidden-pending-qa"),
      font("b.ttf", "other", "hidden-pending-qa"),
    ]);

    expect(groups).toEqual([
      {
        sha256: "same",
        canonical: expect.objectContaining({ path: "a.ttf" }),
        aliases: [expect.objectContaining({ path: "a.ttf" }), expect.objectContaining({ path: "z.ttf" })],
      },
      {
        sha256: "other",
        canonical: expect.objectContaining({ path: "b.ttf" }),
        aliases: [expect.objectContaining({ path: "b.ttf" })],
      },
    ]);
  });

  it("computes cmap coverage without treating it as visual approval", () => {
    expect(computeMappingCoverage(new Set(["a".codePointAt(0)!, "c".codePointAt(0)!]), ["a", "b", "c"])).toEqual({
      present: 2,
      required: 3,
      percent: 66.7,
      missingKeys: ["b"],
    });
  });

  it("retains the seven owner quick-check likely-incompatible flags", () => {
    for (const name of [
      "wije4squarebold.ttf",
      "wije5squarethinletters.ttf",
      "wije6samethicknesstallround.ttf",
      "wije7samethintall.ttf",
      "wije8stylisticthicktall.ttf",
      "Aloka.ttf",
      "HSomananda.ttf",
    ]) {
      expect(isOwnerLikelyIncompatible([`Test/Fonts/Legacy-other/${name}`]), name).toBe(true);
    }
    expect(isOwnerLikelyIncompatible(["Test/Fonts/Legacy-other/Aragalaya.ttf"])).toBe(false);
  });

  it("chunks sheets deterministically at about twenty unique binaries", () => {
    const values = Array.from({ length: 41 }, (_, index) => index);
    expect(chunkQaFonts(values).map((chunk) => chunk.length)).toEqual([20, 20, 1]);
    expect(() => chunkQaFonts(values, 0)).toThrow("INVALID_SHEET_SIZE");
  });
});
