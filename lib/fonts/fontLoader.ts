import {
  FONT_INVENTORY,
  getFontInventoryEntry,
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
    const face = new FontFace(entry.family, `url("${entry.assetPath}")`, {
      style: "normal",
      weight: entry.weights.length > 1 ? "100 900" : String(entry.weights[0]),
      display: "swap",
    });
    const loaded = await face.load();
    document.fonts.add(loaded);
    if (loaded.status !== "loaded") throw new Error("Bundled font did not load.");
    return {
      id: entry.id,
      family: entry.family,
      weight: loaded.weight,
      status: loaded.status,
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
): Promise<VerifiedFontFace[]> {
  if (typeof document === "undefined") return [];
  const ids: CaptionFontId[] = sinhalaRendering === "fm-abhaya"
    ? ["inter", "noto-sans-sinhala", "fm-abhaya"]
    : ["inter", "noto-sans-sinhala"];
  const faces = await Promise.all(ids.map(loadCaptionFont));
  await document.fonts.ready;
  invalidateCaptionLayoutCacheForFontReadiness();
  return faces;
}
