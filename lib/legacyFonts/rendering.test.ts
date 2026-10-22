import { describe, expect, it } from "vitest";
import {
  clearLegacyRenderCacheForTests,
  FM_ABHAYA_HASH,
  legacyRenderCacheSizeForTests,
  prepareLegacyRenderRuns,
  warningCharacters,
} from "./rendering";

describe("FMAbhaya renderer preparation", () => {
  it("keeps Unicode canonical while preparing FM, Inter, and fallback runs", () => {
    const prepared = prepareLegacyRenderRuns("කA1 ඖ");
    expect(prepared.runs.map(({ unicodeText, drawingText, family }) => ({
      unicodeText, drawingText, family,
    }))).toEqual([
      { unicodeText: "ක", drawingText: "l", family: "FMAbhaya" },
      { unicodeText: "A1 ", drawingText: "A1 ", family: "Inter" },
      { unicodeText: "ඖ", drawingText: "ඖ", family: "Noto Sans Sinhala" },
    ]);
    expect(warningCharacters("කA1 ඖ", prepared.warnings)).toEqual(["ඖ"]);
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
