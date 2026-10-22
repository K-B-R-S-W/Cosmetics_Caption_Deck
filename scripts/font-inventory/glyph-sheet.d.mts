export interface GlyphSheetKey {
  key: string;
  codePoint: string;
  label: string;
}

export function printableLegacyKeys(codePoints: Set<number>): GlyphSheetKey[];
export function buildGlyphSheetHtml(options: {
  fontBuffer: Buffer;
  sourcePath: string;
  family: string | null;
  style: string | null;
  sha256: string;
  keys: GlyphSheetKey[];
}): string;
export function generateGlyphSheet(
  fontPath: string,
  outputPath?: string,
): Promise<{ outputPath: string; sourcePath: string; sha256: string; keyCount: number }>;
