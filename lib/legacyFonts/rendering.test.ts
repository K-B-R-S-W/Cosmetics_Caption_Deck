import { describe, expect, it } from "vitest";
import {
  clearLegacyRenderCacheForTests,
  FM_ABHAYA_HASH,
  legacyRenderCacheSizeForTests,
  prepareLegacyRenderRuns,
  splitLegacyConvertedRuns,
  warningCharacters,
} from "./rendering";
import { uni2fm } from "./converter";
import { LEGACY_FONT_INVENTORY } from "@/lib/fonts/fontInventory";

describe("FMAbhaya renderer preparation", () => {
  it("splits a converted result without changing its run semantics", () => {
    const text = "සිංහල A1";

    expect(splitLegacyConvertedRuns(uni2fm(text)))
      .toEqual(prepareLegacyRenderRuns(text));
  });

  it("keeps Unicode canonical while preparing FM, Inter, and fallback runs", () => {
    const prepared = prepareLegacyRenderRuns("කA1 ඖ");
    expect(prepared.runs.map(({ unicodeText, drawingText, family }) => ({
      unicodeText, drawingText, family,
    }))).toEqual([
      { unicodeText: "ක", drawingText: "l", family: "FMAbhaya" },
      { unicodeText: "A1 ", drawingText: "A1 ", family: "Inter" },
      { unicodeText: "ඖ", drawingText: "T!", family: "FMAbhaya" },
    ]);
    expect(warningCharacters("කA1 ඖ", prepared.warnings)).toEqual([]);
  });

  it("falls back to the original Unicode grapheme when an FM key is missing", () => {
    const prepared = prepareLegacyRenderRuns("ක්‍ර", new Set(["l"]));
    expect(prepared.runs).toMatchObject([{
      unicodeText: "ක්‍ර",
      drawingText: "ක්‍ර",
      family: "Noto Sans Sinhala",
      warnings: [{ code: "MISSING_FONT_KEY" }],
    }]);
  });

  it("uses the selected legacy family and reports its missing keys without dropping text", () => {
    const selected = LEGACY_FONT_INVENTORY.slice(1).find((font) =>
      !font.availableLegacyKeys?.includes("®"))!;
    expect(selected).toBeTruthy();
    const prepared = prepareLegacyRenderRuns("ඣ A", selected.id);
    expect(prepared.runs).toContainEqual(expect.objectContaining({
      unicodeText: "ඣ ",
      drawingText: "ඣ ",
      encoding: "unicode",
      family: "Noto Sans Sinhala",
      warnings: [expect.objectContaining({ code: "MISSING_FONT_KEY", key: "®" })],
    }));
    expect(prepared.runs).toContainEqual(expect.objectContaining({
      unicodeText: "A",
      drawingText: "A",
      family: "Inter",
    }));
    expect(warningCharacters("ඣ A", prepared.warnings)).toEqual(["ඣ"]);
  });

  it("draws supported text with the selected legacy font family", () => {
    const selected = LEGACY_FONT_INVENTORY.slice(1).find((font) =>
      font.availableLegacyKeys?.includes("l"))!;
    const prepared = prepareLegacyRenderRuns("ක", selected.id);
    expect(prepared.runs).toEqual([expect.objectContaining({
      drawingText: "l",
      encoding: "fm",
      family: selected.family,
    })]);
  });

  it("keeps a normalized ZWJ ksha run in FM rendering with its informational warning", () => {
    const text = "ආරක්‍ෂා";
    const prepared = prepareLegacyRenderRuns(text);

    expect(prepared.runs).toMatchObject([{
      unicodeText: text,
      drawingText: "wdrlaId",
      encoding: "fm",
      family: "FMAbhaya",
      warnings: [{ code: "ZWJ_NORMALIZED" }],
    }]);
    expect(prepared.runs).toHaveLength(1);
    expect(prepared.runs.some((run) => run.family === "Noto Sans Sinhala")).toBe(false);
    expect(prepared.runs.some((run) => run.drawingText.includes("\u200d"))).toBe(false);
    expect(prepared.warnings).toContainEqual(expect.objectContaining({ code: "ZWJ_NORMALIZED" }));
    expect(warningCharacters(text, prepared.warnings)).toEqual([]);
  });

  it("reports only a genuinely unmapped letter beside a normalized ZWJ run", () => {
    const text = "ආරක්‍ෂා ඌ";
    const prepared = prepareLegacyRenderRuns(text);

    expect(prepared.warnings.map((warning) => warning.code)).toEqual([
      "ZWJ_NORMALIZED",
      "UNMAPPED_UNICODE",
    ]);
    expect(warningCharacters(text, prepared.warnings)).toEqual(["ඌ"]);
  });

  it("continues to force Unicode fallback for an unsupported ZWJ sequence", () => {
    const prepared = prepareLegacyRenderRuns("ක්‍ත");

    expect(prepared.warnings).toContainEqual(expect.objectContaining({
      code: "UNSUPPORTED_SEQUENCE",
    }));
    expect(prepared.runs).toContainEqual(expect.objectContaining({
      encoding: "unicode",
      family: "Noto Sans Sinhala",
      warnings: [expect.objectContaining({ code: "UNSUPPORTED_SEQUENCE" })],
    }));
  });

  it("caches by text, font key set, hash, and mapping version", () => {
    clearLegacyRenderCacheForTests();
    const first = prepareLegacyRenderRuns("සිංහල");
    const second = prepareLegacyRenderRuns("සිංහල");
    expect(second).toBe(first);
    expect(legacyRenderCacheSizeForTests()).toBe(1);
    prepareLegacyRenderRuns("සිංහල", new Set(["i"]));
    expect(legacyRenderCacheSizeForTests()).toBe(2);
    expect(FM_ABHAYA_HASH).toHaveLength(64);
  });
});
