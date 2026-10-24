import {
  FONT_INVENTORY,
  getFontInventoryEntry,
  isUnicodeSinhalaFontId,
  resolveLegacyFontId,
  type CaptionFontId,
} from "./fontInventory";
import { invalidateCaptionLayoutCacheForFontReadiness } from "../renderer/canvasRenderer";

export interface VerifiedFontFace {
  id: CaptionFontId;
  family: string;
  weight: string;
  status: FontFaceLoadStatus;
  hash: string;
}

const loadCache = new Map<string, Promise<VerifiedFontFace>>();

export function resetFontLoadCacheForTests(): void {
  loadCache.clear();
}

export function loadCaptionFont(id: CaptionFontId): Promise<VerifiedFontFace> {
  const entry = getFontInventoryEntry(id);
  const cacheKey = `${entry.id}:${entry.sha256}`;
  const cached = loadCache.get(cacheKey);
  if (cached) return cached;
  const load = (async () => {
    if (typeof document === "undefined" || !document.fonts || typeof FontFace === "undefined") {
      throw new Error("Bundled fonts are unavailable in this environment.");
    }
    const loadedFaces = await Promise.all(entry.faces.map(async (source) => {
      const face = new FontFace(entry.family, `url("${source.assetPath}")`, {
        style: "normal",
        weight: source.weights.length > 1
          ? `${Math.min(...source.weights)} ${Math.max(...source.weights)}`
          : String(source.weights[0]),
        display: "swap",
      });
      const loaded = await face.load();
      document.fonts.add(loaded);
      if (loaded.status !== "loaded") throw new Error("Bundled font did not load.");
      return loaded;
    }));
    return {
      id: entry.id,
      family: entry.family,
      weight: entry.weights.join(" "),
      status: "loaded" as const,
      hash: entry.sha256,
    };
  })();
  loadCache.set(cacheKey, load);
  load.catch(() => loadCache.delete(cacheKey));
  return load;
}

export async function ensureFontsLoaded(): Promise<VerifiedFontFace[]> {
  if (typeof document === "undefined") return [];
  const faces = await Promise.all(FONT_INVENTORY
    .filter((font) => font.loadPolicy === "core")
    .map((font) => loadCaptionFont(font.id)));
  await document.fonts.ready;
  return faces;
}

export async function ensureRenderingFontsLoaded(
  sinhalaRendering: "unicode" | "fm-abhaya",
  selection: Readonly<{
    englishFontFamily?: CaptionFontId;
    sinhalaFontFamily?: CaptionFontId;
  }> = {},
): Promise<VerifiedFontFace[]> {
  if (typeof document === "undefined") return [];
  const ids: CaptionFontId[] = [
    selection.englishFontFamily ?? "inter",
    ...(sinhalaRendering === "fm-abhaya"
      ? [
          "noto-sans-sinhala",
          resolveLegacyFontId(selection.sinhalaFontFamily),
        ]
      : [
          isUnicodeSinhalaFontId(selection.sinhalaFontFamily)
            ? selection.sinhalaFontFamily
            : "noto-sans-sinhala",
        ]),
  ];
  const faces = await Promise.all([...new Set(ids)].map(loadCaptionFont));
  await document.fonts.ready;
  invalidateCaptionLayoutCacheForFontReadiness();
  return faces;
}
