export type CaptionFontId = "inter" | "noto-sans-sinhala";

export type FontInventoryEntry = Readonly<{
  id: CaptionFontId;
  name: string;
  family: string;
  assetPath: `/fonts/${string}`;
  sha256: string;
  encoding: "latin" | "unicode";
  weights: readonly (400 | 700)[];
  italic: false;
  source: string;
  version: string;
  license: "SIL Open Font License 1.1";
  licensePath: "/fonts/OFL.txt";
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
    weights: [400, 700],
    italic: false,
    source: "Noto Project, https://github.com/notofonts/sinhala",
    version: "2.006",
    license: "SIL Open Font License 1.1",
    licensePath: "/fonts/OFL.txt",
    copyright: "Copyright 2022 The Noto Project Authors",
    verificationStatus: "verified",
  },
]);

export function getFontInventoryEntry(id: CaptionFontId): FontInventoryEntry {
  const entry = FONT_INVENTORY.find((font) => font.id === id);
  if (!entry) throw new Error("Unknown bundled caption font.");
  return entry;
}
