import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  ENGLISH_FONT_INVENTORY,
  FONT_INVENTORY,
  SINHALA_FONT_INVENTORY,
} from "./fontInventory";

describe("bundled font inventory", () => {
  it("records every enabled binary by hash and keeps assets local", () => {
    expect(ENGLISH_FONT_INVENTORY).toHaveLength(42);
    expect(SINHALA_FONT_INVENTORY).toHaveLength(31);
    expect(new Set(FONT_INVENTORY.map((font) => font.id)).size).toBe(FONT_INVENTORY.length);
    expect(FONT_INVENTORY.some((font) => /nirmala/iu.test(font.name))).toBe(false);
    for (const font of FONT_INVENTORY) {
      expect(font.faces.length).toBeGreaterThan(0);
      expect(font.italic).toBe(false);
      expect(font.sourceUrl).toBeTruthy();
      for (const face of font.faces) {
        const bytes = fs.readFileSync(path.join("public", face.assetPath));
        expect(createHash("sha256").update(bytes).digest("hex")).toBe(face.sha256);
        expect(face.assetPath.startsWith("/fonts/")).toBe(true);
        expect(face.assetPath).not.toMatch(/^https?:/u);
      }
    }
  });

  it("keeps only core fonts on the startup path", () => {
    expect(FONT_INVENTORY.filter((font) => font.loadPolicy === "core").map((font) => font.id))
      .toEqual(["inter", "noto-sans-sinhala"]);
    expect(FONT_INVENTORY.filter((font) => font.loadPolicy === "on-selection").length)
      .toBe(FONT_INVENTORY.length - 2);
  });

  it("records the two owner-confirmed shaping defects without removing their binaries", () => {
    expect(SINHALA_FONT_INVENTORY.find((font) => font.id === "af-sigiri"))
      .toMatchObject({ verificationStatus: "hidden-known-defect" });
    expect(SINHALA_FONT_INVENTORY.find((font) => font.id === "afsandarenu"))
      .toMatchObject({ verificationStatus: "hidden-known-defect" });
    expect(SINHALA_FONT_INVENTORY.find((font) => font.id === "atlas-chirani"))
      .toMatchObject({ decorative: true });
  });

  it("records the approved legacy and Stage 2D licensing evidence", () => {
    expect(FONT_INVENTORY.find((font) => font.id === "fm-abhaya")).toMatchObject({
      family: "FMAbhaya",
      encoding: "fm",
      loadPolicy: "on-selection",
      weights: [400],
      license: "Team permission confirmed 2026-10-03",
      licensePath: "Test/evidence/font-licensing/2026-10-03-team-permission.md",
    });
    for (const font of FONT_INVENTORY.filter((entry) => entry.id !== "inter" && entry.id !== "noto-sans-sinhala")) {
      expect(fs.existsSync(font.licensePath)).toBe(true);
    }
  });

  it("ships the complete core license and attribution notices", () => {
    expect(fs.readFileSync("public/fonts/OFL.txt", "utf8"))
      .toContain("SIL OPEN FONT LICENSE Version 1.1");
    const notices = fs.readFileSync("THIRD_PARTY_NOTICES.md", "utf8");
    expect(notices).toContain("Inter 4.001");
    expect(notices).toContain("Noto Sans Sinhala 2.006");
    expect(notices).toContain("FM Abhaya");
    expect(notices).toContain("2026-10-03-team-permission.md");
  });
});
