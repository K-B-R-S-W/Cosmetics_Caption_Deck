import { describe, expect, it } from "vitest";
import { buildGlyphSheetHtml, printableLegacyKeys } from "../scripts/font-inventory/glyph-sheet.mjs";

describe("offline legacy-font glyph sheet", () => {
  it("keeps only printable ASCII and Latin-1 cmap keys in code-point order", () => {
    const keys = printableLegacyKeys(new Set([0x100, 0xff, 0x1f, 0x20, 0x7e, 0x7f, 0xa0, 0xef]));
    expect(keys).toEqual([
      { key: " ", codePoint: "U+0020", label: "SPACE" },
      { key: "~", codePoint: "U+007E", label: "~" },
      { key: " ", codePoint: "U+00A0", label: "NBSP" },
      { key: "ï", codePoint: "U+00EF", label: "ï" },
      { key: "ÿ", codePoint: "U+00FF", label: "ÿ" },
    ]);
  });

  it("generates a deterministic self-contained page with escaped metadata and filtering", () => {
    const options = {
      fontBuffer: Buffer.from([0, 1, 2, 3]),
      sourcePath: "Test/Fonts/FM-Fonts/<font>.ttf",
      family: "A & B",
      style: "Regular",
      sha256: "abc123",
      keys: [{ key: "<", codePoint: "U+003C", label: "<" }],
    };
    const first = buildGlyphSheetHtml(options);
    const second = buildGlyphSheetHtml(options);
    expect(first).toBe(second);
    expect(first).toContain("data:font/ttf;base64,AAECAw==");
    expect(first).toContain("Test/Fonts/FM-Fonts/&lt;font&gt;.ttf");
    expect(first).toContain("A &amp; B");
    expect(first).toContain("U+003C");
    expect(first).toContain('id="filter"');
    expect(first).not.toContain("https://");
  });
});
