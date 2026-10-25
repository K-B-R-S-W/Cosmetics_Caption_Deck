import inventory from "../../data/fonts/legacy-font-inventory.json";
import {
  getFontInventoryEntry,
  resolveLegacyFontId,
  type CaptionFontId,
} from "@/lib/fonts/fontInventory";
import {
  uni2fm,
  type LegacyWarning,
  type Uni2FmResult,
} from "./converter";
import { LEGACY_MAPPING_VERSION } from "./mappingData";

export const FM_ABHAYA_FONT_ID = "fm-abhaya" as const;
export const FM_ABHAYA_FAMILY = "FMAbhaya" as const;
export const FM_ABHAYA_HASH =
  "84ef1150b4bd2063a6f3f804be2e45417914d37a4ee02b0b8c73863478c72afb" as const;

export type LegacyRenderRun = Readonly<{
  unicodeText: string;
  drawingText: string;
  encoding: "fm" | "unicode";
  family: string;
  unicodeSpan: Readonly<{ start: number; end: number; unit: "grapheme" }>;
  warnings: readonly LegacyWarning[];
}>;

export type LegacyRenderPreparation = Readonly<{
  runs: readonly LegacyRenderRun[];
  warnings: readonly LegacyWarning[];
}>;

const cache = new Map<string, LegacyRenderPreparation>();

function isInformationalWarning(warning: LegacyWarning): boolean {
  return warning.code === "ZWJ_NORMALIZED";
}

function graphemes(text: string): string[] {
  const segmenter = new Intl.Segmenter("si", { granularity: "grapheme" });
  return [...segmenter.segment(text.normalize("NFC"))].map((entry) => entry.segment);
}

function inventoryKeys(): ReadonlySet<string> {
  const entry = inventory.fonts.find((font) => font.sha256 === FM_ABHAYA_HASH) as
    | { cmapPrintableKeys?: string[] }
    | undefined;
  return new Set(entry?.cmapPrintableKeys ?? []);
}

export function prepareLegacyRenderRuns(
  text: string,
  legacyFontOrKeys: CaptionFontId | ReadonlySet<string> = FM_ABHAYA_FONT_ID,
): LegacyRenderPreparation {
  const resolvedId = typeof legacyFontOrKeys === "string"
    ? resolveLegacyFontId(legacyFontOrKeys)
    : FM_ABHAYA_FONT_ID;
  const entry = getFontInventoryEntry(resolvedId);
  const availableFontKeys = typeof legacyFontOrKeys !== "string"
    ? legacyFontOrKeys
    : resolvedId === FM_ABHAYA_FONT_ID
      ? inventoryKeys()
      : new Set(entry.availableLegacyKeys ?? []);
  const keySignature = [...availableFontKeys].sort().join("");
  const cacheKey = `${LEGACY_MAPPING_VERSION}:${entry.sha256}:${keySignature}:${text}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const converted = uni2fm(text, { availableFontKeys });
  const prepared = splitLegacyConvertedRuns(converted, entry.family);
  cache.set(cacheKey, prepared);
  return prepared;
}

export function splitLegacyConvertedRuns(
  converted: Uni2FmResult,
  legacyFamily: string = FM_ABHAYA_FAMILY,
): LegacyRenderPreparation {
  const sourceGraphemes = graphemes(converted.normalizedText);
  const runs = converted.runs.map((run): LegacyRenderRun => {
    const unicodeText = sourceGraphemes
      .slice(run.unicodeSpan.start, run.unicodeSpan.end)
      .join("");
    const useFm = run.encoding === "fm" && run.warnings.every(isInformationalWarning);
    return Object.freeze({
      unicodeText,
      drawingText: useFm ? run.drawingText : unicodeText,
      encoding: useFm ? "fm" : "unicode",
      family: useFm
        ? legacyFamily
        : run.script === "sinhala"
          ? "Noto Sans Sinhala"
          : "Inter",
      unicodeSpan: Object.freeze({ ...run.unicodeSpan }),
      warnings: Object.freeze([...run.warnings]),
    });
  });
  return Object.freeze({
    runs: Object.freeze(runs),
    warnings: Object.freeze([...converted.warnings]),
  });
}

export function clearLegacyRenderCacheForTests(): void {
  cache.clear();
}

export function legacyRenderCacheSizeForTests(): number {
  return cache.size;
}

export function warningCharacters(
  text: string,
  warnings: readonly LegacyWarning[],
): string[] {
  const source = graphemes(text);
  return [...new Set(warnings
    .filter((warning) => !isInformationalWarning(warning))
    .map((warning) =>
      warning.code === "UNMAPPED_UNICODE"
        ? warning.character
        : source[warning.position] ?? "",
    )
    .filter(Boolean))];
}
