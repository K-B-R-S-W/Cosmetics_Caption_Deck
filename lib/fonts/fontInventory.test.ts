import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { FONT_INVENTORY } from "./fontInventory";

describe("bundled font inventory", () => {
  it("matches every tracked binary and exposes only approved Unicode/Latin fonts", () => {
    expect(FONT_INVENTORY.map((font) => font.id)).toEqual([
      "inter",
      "noto-sans-sinhala",
    ]);
    for (const font of FONT_INVENTORY) {
      const bytes = fs.readFileSync(path.join("public", font.assetPath));
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(font.sha256);
      expect(font.assetPath.startsWith("/fonts/")).toBe(true);
      expect(font.assetPath).not.toMatch(/^https?:/u);
      expect(font.weights).toEqual([400, 700]);
      expect(font.italic).toBe(false);
      expect(font.license).toBe("SIL Open Font License 1.1");
      expect(font.verificationStatus).toBe("verified");
    }
  });

  it("ships the complete license and attribution notices", () => {
    expect(fs.readFileSync("public/fonts/OFL.txt", "utf8"))
      .toContain("SIL OPEN FONT LICENSE Version 1.1");
    const notices = fs.readFileSync("THIRD_PARTY_NOTICES.md", "utf8");
    expect(notices).toContain("Inter 4.001");
    expect(notices).toContain("Noto Sans Sinhala 2.006");
  });
});
