import { isImportedFontId, importedFontId, type UserFont } from "../userFonts/types";
import stage2dCatalog from "@/data/fonts/stage2d-font-inventory.json";
import legacyCatalog from "@/data/fonts/legacy-font-bundled-inventory.json";

export type CaptionFontId = string;
export type CaptionFontWeight = 400 | 700;

export type FontFaceInventoryEntry = Readonly<{
  assetPath: `/fonts/${string}`;
  sha256: string;
  sizeBytes: number;
  weights: readonly CaptionFontWeight[];
}>;

export type FontInventoryEntry = Readonly<{
  id: CaptionFontId;
  name: string;
  family: string;
  assetPath: `/fonts/${string}`;
  faces: readonly FontFaceInventoryEntry[];
  sha256: string;
  encoding: "latin" | "unicode" | "fm";
  category: string;
  loadPolicy: "core" | "on-selection";
  weights: readonly CaptionFontWeight[];
  italic: false;
  source: string;
  sourceUrl: string;
  version: string;
  license: string;
  licensePath: string;
  copyright: string;
  verificationStatus: string;
  reviewStatus?: "owner-pending" | "approved" | "rejected";
  aliases?: readonly string[];
  sourceFileName?: string;
  availableLegacyKeys?: readonly string[];
  decorative?: boolean;
  knownIssue?: string | null;
}>;

const core: readonly FontInventoryEntry[] = [
  {
    id: "inter",
    name: "Inter",
    family: "Inter",
    assetPath: "/fonts/Inter-Variable.ttf",
    faces: [{
      assetPath: "/fonts/Inter-Variable.ttf",
      sha256: "29160a80ff49ddcab2c97711247e08b1fab27a484a329ce8b813d820dc559031",
      sizeBytes: 876576,
      weights: [400, 700],
    }],
    sha256: "29160a80ff49ddcab2c97711247e08b1fab27a484a329ce8b813d820dc559031",
    encoding: "latin",
    category: "clean-sans",
    loadPolicy: "core",
    weights: [400, 700],
    italic: false,
    source: "Inter Project, https://github.com/rsms/inter",
    sourceUrl: "https://github.com/rsms/inter",
    version: "4.001 (git-66647c0bb)",
    license: "SIL Open Font License 1.1",
    licensePath: "/fonts/OFL.txt",
    copyright: "Copyright 2016 The Inter Project Authors",
    verificationStatus: "verified",
    reviewStatus: "approved",
  },
  {
    id: "noto-sans-sinhala",
    name: "Noto Sans Sinhala",
    family: "Noto Sans Sinhala",
    assetPath: "/fonts/NotoSansSinhala-Variable.ttf",
    faces: [{
      assetPath: "/fonts/NotoSansSinhala-Variable.ttf",
      sha256: "9bd93e407a278075be403324063bc94a7e306c44de4df81214e932330c22eecf",
      sizeBytes: 1181956,
      weights: [400, 700],
    }],
    sha256: "9bd93e407a278075be403324063bc94a7e306c44de4df81214e932330c22eecf",
    encoding: "unicode",
    category: "unicode-sinhala",
    loadPolicy: "core",
    weights: [400, 700],
    italic: false,
    source: "Noto Project, https://github.com/notofonts/sinhala",
    sourceUrl: "https://github.com/notofonts/sinhala",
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
    faces: [{
      assetPath: "/fonts/FM-Abhaya.ttf",
      sha256: "84ef1150b4bd2063a6f3f804be2e45417914d37a4ee02b0b8c73863478c72afb",
      sizeBytes: 87160,
      weights: [400],
    }],
    sha256: "84ef1150b4bd2063a6f3f804be2e45417914d37a4ee02b0b8c73863478c72afb",
    encoding: "fm",
    category: "legacy-sinhala",
    loadPolicy: "on-selection",
    weights: [400],
    italic: false,
    source: "Test/Fonts/FM-Fonts/FM-Abhaya.TTF",
    sourceUrl: "Test/Fonts/FM-Fonts/FM-Abhaya.TTF",
    version: "canonical binary 84ef1150b4bd",
    license: "Team permission confirmed 2026-10-03",
    licensePath: "Test/evidence/font-licensing/2026-10-03-team-permission.md",
    copyright: "Owner-stated team permission record",
    verificationStatus: "verified",
    reviewStatus: "approved",
  },
];

type CatalogEntry = (typeof stage2dCatalog.english)[number] | (typeof stage2dCatalog.sinhala)[number];

function fromCatalog(entry: CatalogEntry, encoding: "latin" | "unicode"): FontInventoryEntry {
  const faces = entry.faces.map((face) => ({
    assetPath: face.assetPath as `/fonts/${string}`,
    sha256: face.sha256,
    sizeBytes: face.sizeBytes,
    weights: face.weights as CaptionFontWeight[],
  }));
  return {
    ...entry,
    assetPath: faces[0].assetPath,
    faces,
    sha256: faces.map((face) => face.sha256).join(":"),
    encoding,
    loadPolicy: "on-selection",
    weights: entry.weights as CaptionFontWeight[],
    italic: false,
    copyright: "See the recorded license file.",
  };
}

function fromLegacyCatalog(entry: (typeof legacyCatalog.enabled)[number]): FontInventoryEntry {
  return {
    id: entry.id,
    name: entry.name,
    family: entry.family,
    assetPath: entry.assetPath as `/fonts/${string}`,
    faces: [{
      assetPath: entry.assetPath as `/fonts/${string}`,
      sha256: entry.sha256,
      sizeBytes: entry.sizeBytes,
      weights: [400],
    }],
    sha256: entry.sha256,
    encoding: "fm",
    category: entry.category,
    loadPolicy: "on-selection",
    weights: [400],
    italic: false,
    source: entry.sourcePath,
    sourceUrl: entry.sourcePath,
    version: `binary ${entry.sha256.slice(0, 12)}`,
    license: entry.license,
    licensePath: entry.licensePath,
    copyright: "Owner-stated team permission record",
    verificationStatus: "owner-pending",
    reviewStatus: entry.reviewStatus as "owner-pending" | "approved" | "rejected",
    aliases: entry.aliases,
    sourceFileName: entry.sourceFileName,
    availableLegacyKeys: entry.availableLegacyKeys,
  };
}

export const ENGLISH_FONT_INVENTORY: readonly FontInventoryEntry[] = Object.freeze([
  core[0],
  ...stage2dCatalog.english.map((entry) => fromCatalog(entry, "latin")),
]);

export const SINHALA_FONT_INVENTORY: readonly FontInventoryEntry[] = Object.freeze([
  core[1],
  ...stage2dCatalog.sinhala.map((entry) => fromCatalog(entry, "unicode")),
]);

const bundledLegacyFonts = legacyCatalog.enabled.map(fromLegacyCatalog);

export const LEGACY_FONT_INVENTORY: readonly FontInventoryEntry[] = Object.freeze([
  core[2],
  ...["legacy-fm", "legacy-4u", "legacy-other"].flatMap((category) =>
    bundledLegacyFonts.filter((font) => font.category === category),
  ),
]);

export const FONT_INVENTORY: readonly FontInventoryEntry[] = Object.freeze([
  ...core,
  ...stage2dCatalog.english.map((entry) => fromCatalog(entry, "latin")),
  ...stage2dCatalog.sinhala.map((entry) => fromCatalog(entry, "unicode")),
  ...bundledLegacyFonts,
]);

const importedEntries = new Map<string, FontInventoryEntry>();
export function registerImportedFonts(fonts:readonly UserFont[]) {
  importedEntries.clear();
  for(const font of fonts){
    const id=importedFontId(font.sha256), assetPath=`/api/user-fonts/${font.sha256}`;
    importedEntries.set(id,{
      id,name:font.displayName+" - Imported ("+font.script+")",family:font.familyName,
      assetPath:assetPath as `/fonts/${string}`,
      faces:[{assetPath:assetPath as `/fonts/${string}`,sha256:font.sha256,sizeBytes:font.byteSize,weights:[400]}],
      sha256:font.sha256,encoding:font.kind==="legacy_fm"?"fm":font.script==="english"?"latin":"unicode",
      category:font.kind==="legacy_fm"?"legacy-imported":"imported-"+font.script,loadPolicy:"on-selection",
      weights:[400],italic:false,source:"Account import",sourceUrl:"",version:font.sha256,license:"Owner attested",licensePath:"",
      copyright:"Owner attested",verificationStatus:"imported",reviewStatus:"approved",
      availableLegacyKeys:font.coverage.map(point=>String.fromCodePoint(point)),
    });
  }
}
export function importedFontEntries(script:"english"|"sinhala"):readonly FontInventoryEntry[] {
 return [...importedEntries.values()].filter(font=>script==="english"?font.encoding!=="fm"&&font.category!=="imported-sinhala":font.category!=="imported-english");
}
export function hasImportedFont(id:string){return importedEntries.has(id);}
export function getFontInventoryEntry(id: CaptionFontId): FontInventoryEntry {
  const entry = importedEntries.get(id) ?? FONT_INVENTORY.find((font) => font.id === id);
  if (!entry && isImportedFontId(id)) return core[0];
  if (!entry) throw new Error("Unknown bundled caption font.");
  return entry;
}

export function isEnglishFontId(id: unknown): id is CaptionFontId {
  return typeof id === "string" && (ENGLISH_FONT_INVENTORY.some((font) => font.id === id) || importedFontEntries("english").some(font=>font.id===id));
}

export function isSinhalaFontId(id: unknown): id is CaptionFontId {
  return typeof id === "string" && (
    SINHALA_FONT_INVENTORY.some((font) => font.id === id) ||
    LEGACY_FONT_INVENTORY.some((font) => font.id === id) || importedFontEntries("sinhala").some(font=>font.id===id)
  );
}

export function isUnicodeSinhalaFontId(id: unknown): id is CaptionFontId {
  return typeof id === "string" && (SINHALA_FONT_INVENTORY.some((font) => font.id === id) || importedFontEntries("sinhala").some(font=>font.id===id && font.encoding!=="fm"));
}

export function isLegacyFontId(id: unknown): id is CaptionFontId {
  return typeof id === "string" && (LEGACY_FONT_INVENTORY.some((font) => font.id === id) || importedFontEntries("sinhala").some(font=>font.id===id && font.encoding==="fm"));
}

export function resolveLegacyFontId(id: unknown): CaptionFontId {
  return isLegacyFontId(id) ? id : "fm-abhaya";
}

export function fontFamilyName(id: CaptionFontId): string {
  return getFontInventoryEntry(id).family;
}

export function supportedWeight(id: CaptionFontId, requested: CaptionFontWeight): CaptionFontWeight {
  const entry = getFontInventoryEntry(id);
  return entry.weights.includes(requested) ? requested : entry.weights[0];
}
