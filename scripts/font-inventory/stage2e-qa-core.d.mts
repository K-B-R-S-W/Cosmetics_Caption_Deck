export interface Stage2eQaFontLike {
  path: string;
  sha256: string;
  releaseStatus: string;
  proposedDesignFamily?: string;
  sizeBytes?: number;
  embeddedNames?: unknown;
  encoding?: unknown;
  licensing?: unknown;
}

export const STAGE2E_QA_SCHEMA_VERSION: number;
export const STAGE2E_SHEET_SIZE: number;
export function parseCurrentMappingKeys(source: string): string[];
export function isOwnerLikelyIncompatible(paths: string[]): boolean;
export function selectQaFiles<T extends Stage2eQaFontLike>(fonts: T[]): T[];
export function groupQaFilesByHash<T extends Stage2eQaFontLike>(fonts: T[]): Array<{
  sha256: string;
  canonical: T;
  aliases: T[];
}>;
export function computeMappingCoverage(codePoints: Set<number>, requiredKeys: string[]): {
  present: number;
  required: number;
  percent: number;
  missingKeys: string[];
};
export function chunkQaFonts<T>(fonts: T[], size?: number): T[][];
export function buildStage2eQaInventory(options: {
  rootDirectory: string;
  fullInventory: any;
  mappingSource: string;
}): Promise<any>;
export function serializeStage2eQaInventory(inventory: any): string;
export function renderStage2eQaEvidence(inventory: any): string;
