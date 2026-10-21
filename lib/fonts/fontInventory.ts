export type CaptionFontId = "inter" | "noto-sans-sinhala" | "fm-abhaya";

export type FontInventoryEntry = Readonly<{
  id: CaptionFontId;
  name: string;
  family: string;
  assetPath: `/fonts/${string}`;
  sha256: string;
  encoding: "latin" | "unicode" | "fm";
  loadPolicy: "core" | "on-selection";
  weights: readonly (400 | 700)[];
  italic: false;
  source: string;
  version: string;
  license: "SIL Open Font License 1.1" | "Team permission confirmed 2026-10-03";
  licensePath: string;
  copyright: string;
  verificationStatus: "verified";
}>;

export const FONT_INVENTORY: readonly FontInventoryEntry[] = Object.freeze([
  {
    id: "inter",
    name: "Inter",
    family: "Inter",
    assetPath: "/fonts/Inter-Variable.ttf",
    sha256: "29160a80ff49ddcab2c97711247e08b1fab27a484a329ce8b813d820dc559031",
    encoding: "latin",
    loadPolicy: "core",
    weights: [400, 700],
    italic: false,
    source: "Inter Project, https://github.com/rsms/inter",
    version: "4.001 (git-66647c0bb)",
    license: "SIL Open Font License 1.1",
    licensePath: "/fonts/OFL.txt",
    copyright: "Copyright 2016 The Inter Project Authors",
    verificationStatus: "verified",
  },
  {
    id: "noto-sans-sinhala",
    name: "Noto Sans Sinhala",
    family: "Noto Sans Sinhala",
    assetPath: "/fonts/NotoSansSinhala-Variable.ttf",
    sha256: "9bd93e407a278075be403324063bc94a7e306c44de4df81214e932330c22eecf",
    encoding: "unicode",
    loadPolicy: "core",
    weights: [400, 700],
    italic: false,
    source: "Noto Project, https://github.com/notofonts/sinhala",
    version: "2.006",
    license: "SIL Open Font License 1.1",
    licensePath: "/fonts/OFL.txt",
    copyright: "Copyright 2022 The Noto Project Authors",
    verificationStatus: "verified",
  },
  {
    id: "fm-abhaya",
    name: "FM Abhaya",
    family: "FMAbhaya",
    assetPath: "/fonts/FM-Abhaya.ttf",
    sha256: "84ef1150b4bd2063a6f3f804be2e45417914d37a4ee02b0b8c73863478c72afb",
    encoding: "fm",
    loadPolicy: "on-selection",
    weights: [400],
    italic: false,
    source: "Test/Fonts/FM-Fonts/FM-Abhaya.TTF",
    version: "canonical binary 84ef1150b4bd",
    license: "Team permission confirmed 2026-10-03",
    licensePath: "Test/evidence/font-licensing/2026-10-03-team-permission.md",
    copyright: "Owner-stated team permission record",
    verificationStatus: "verified",
  },
]);

export function getFontInventoryEntry(id: CaptionFontId): FontInventoryEntry {
  const entry = FONT_INVENTORY.find((font) => font.id === id);
  if (!entry) throw new Error("Unknown bundled caption font.");
  return entry;
}
