export interface CoverageRequirements {
  pickerEntries: string[];
  categories: Record<string, Array<{ key: string; codePoint: string }>>;
}

export const INVENTORY_SCHEMA_VERSION: number;
export const LICENSE_RECORD: string;
export const LICENSE_CONFIRMATION_PATH: string;
export function normalizeInventoryPath(rootDirectory: string, filePath: string): string;
export function proposeDesignFamily(filePath: string): string;
export function guessEncoding(filePath: string): { value: string; confidence: "guess" };
export function readFontNames(buffer: Buffer): { family: string | null; style: string | null };
export function readCmapCodePoints(buffer: Buffer): Set<number>;
export function parseCoverageRequirements(source: string): CoverageRequirements;
export function computeCoverage(
  codePoints: Set<number>,
  requirements: CoverageRequirements,
): Record<string, { present: number; required: number; keys: Array<{ key: string; codePoint: string; present: boolean }> }>;
export function groupDuplicateHashes<T extends { sha256: string; path: string }>(
  fonts: T[],
): Array<{ sha256: string; paths: string[] }>;
export function buildInventory(options: {
  rootDirectory: string;
  fontsDirectory: string;
  mappingSourcePath: string;
}): Promise<any>;
export function serializeInventory(inventory: any): string;
export function renderEvidence(inventory: any): string;
