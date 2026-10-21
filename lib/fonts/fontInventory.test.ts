import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { FONT_INVENTORY } from "./fontInventory";

describe("bundled font inventory", () => {
  it("matches every tracked binary and exposes only approved caption fonts", () => {
    expect(FONT_INVENTORY.map((font) => font.id)).toEqual([
      "inter",
      "noto-sans-sinhala",
      "fm-abhaya",
    ]);
    for (const font of FONT_INVENTORY) {
      const bytes = fs.readFileSync(path.join("public", font.assetPath));
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(font.sha256);
      expect(font.assetPath.startsWith("/fonts/")).toBe(true);
      expect(font.assetPath).not.toMatch(/^https?:/u);
      expect(font.italic).toBe(false);
      expect(font.verificationStatus).toBe("verified");
    }
    expect(FONT_INVENTORY.find((font) => font.id === "fm-abhaya")).toMatchObject({
      family: "FMAbhaya",
      encoding: "fm",
      loadPolicy: "on-selection",
      weights: [400],
      license: "Team permission confirmed 2026-10-03",
      licensePath: "Test/evidence/font-licensing/2026-10-03-team-permission.md",
    });
  });

  it("ships the complete license and attribution notices", () => {
    expect(fs.readFileSync("public/fonts/OFL.txt", "utf8"))
      .toContain("SIL OPEN FONT LICENSE Version 1.1");
    const notices = fs.readFileSync("THIRD_PARTY_NOTICES.md", "utf8");
    expect(notices).toContain("Inter 4.001");
    expect(notices).toContain("Noto Sans Sinhala 2.006");
    expect(notices).toContain("FM Abhaya");
    expect(notices).toContain("2026-10-03-team-permission.md");
  });
});
