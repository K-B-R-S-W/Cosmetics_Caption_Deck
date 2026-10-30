export type FontKind = "unicode" | "legacy_fm";
export type FontScript = "sinhala" | "english" | "both";
export type UserFont = {
  id: string; sha256: string; displayName: string; familyName: string;
  format: "ttf" | "otf"; kind: FontKind; script: FontScript;
  byteSize: number; coverage: number[]; partial: boolean; legacyEligible: boolean;
};
export const importedFontId = (hash: string) => `user-font:${hash}`;
export function isImportedFontId(value: unknown): value is string {
  return typeof value === "string" && /^user-font:[a-f0-9]{64}$/.test(value);
}
export const fontHash = (id: string) => id.slice("user-font:".length);
export const FONT_LIMITS = { bytes: 4 * 1024 * 1024, tables: 256, glyphs: 16384, parseMs: 2000, perAccount: 20 } as const;
export const LATIN_POINTS = [...new Set([...Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,!?;:'()-/").map(c => c.codePointAt(0)!), 0x22])];
export const SINHALA_POINTS = Array.from({length:128}, (_, i) => 0x0d80+i);
export const FONT_MESSAGES = {
  FONT_INVALID: "This font file could not be validated. Choose a valid TTF or OTF font.",
  FONT_TOO_LARGE: "Choose a font smaller than 4 MiB.",
  FONT_VALIDATION_UNAVAILABLE: "Font validation is temporarily unavailable. Try again later.",
  FONT_PARSE_TIMEOUT: "Font validation took too long. Choose another font.",
  FONT_NO_SCRIPT: "This font has no supported Sinhala or English characters.",
  FONT_LEGACY_KEYS: "This font does not cover the required FM mapping keys.",
  FONT_LICENSE_REQUIRED: "Confirm that you have permission to use this font.",
  FONT_APPROVAL_REQUIRED: "Review and approve the legacy preview before saving.",
  FONT_DUPLICATE: "This font is already imported.",
  FONT_LIMIT: "Remove an imported font before adding another.",
  FONT_NOT_FOUND: "This imported font is unavailable. A bundled font is used for display.",
  FONT_UNAVAILABLE: "Imported fonts are unavailable. Try again later.",
  FONT_RATE_LIMITED: "Too many font changes. Wait a minute and try again.",
} as const;
export class UserFontError extends Error {
  constructor(readonly code: keyof typeof FONT_MESSAGES) { super(code); }
}
