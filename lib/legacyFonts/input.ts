import { fm2uni, type LegacyWarning } from "./converter";
import { LEGACY_MAPPING_VERSION } from "./mappingData";

export const LEGACY_INPUT_LAYOUT = Object.freeze({
  id: "fm-abhaya",
  label: "FM Abhaya",
  mappingVersion: LEGACY_MAPPING_VERSION,
  clipboardFamilyNames: ["FMAbhaya", "FM Abhaya", "FM-Abhaya"],
});

export type LegacyComposition = Readonly<{
  buffer: string;
  unicodePreview: string;
  warnings: readonly LegacyWarning[];
}>;

export type PasteClassification = "fm" | "english";

export type LegacyPasteToken = Readonly<{
  id: string;
  text: string;
  whitespace: boolean;
  classification: PasteClassification;
  classificationSource: "clipboard-font" | "guess" | "literal";
}>;

export type LegacyPasteProposal = Readonly<{
  originalPlainText: string;
  originalHtml: string;
  tokens: readonly LegacyPasteToken[];
}>;

export type RenderedPasteProposal = Readonly<{
  unicodeText: string;
  warnings: readonly LegacyWarning[];
}>;

const COMMON_ENGLISH_WORDS = new Set(
  "the and you for are with this that have from your not but can will all our free pay buy now new get just more one out use how what when".split(" "),
);

export function updateLegacyComposition(buffer: string): LegacyComposition {
  const converted = fm2uni(buffer);
  return {
    buffer,
    unicodePreview: converted.unicodeText,
    warnings: converted.warnings,
  };
}

export function appendLegacyComposition(
  composition: LegacyComposition,
  key: string,
): LegacyComposition {
  return updateLegacyComposition(composition.buffer + key);
}

export function backspaceLegacyComposition(
  composition: LegacyComposition,
): LegacyComposition {
  return updateLegacyComposition(Array.from(composition.buffer).slice(0, -1).join(""));
}

export function insertCommittedLegacyText(
  text: string,
  selectionStart: number,
  selectionEnd: number,
  composition: LegacyComposition,
  delimiter = "",
): Readonly<{ ok: true; text: string; caret: number }> |
  Readonly<{ ok: false; warnings: readonly LegacyWarning[] }> {
  if (composition.warnings.length > 0) {
    return { ok: false, warnings: composition.warnings };
  }
  const inserted = composition.unicodePreview + delimiter;
  return {
    ok: true,
    text: text.slice(0, selectionStart) + inserted + text.slice(selectionEnd),
    caret: selectionStart + inserted.length,
  };
}

export function isLegacyCommitDelimiter(key: string): boolean {
  return key === " " || key === "Enter" || key === "Tab";
}

export function normalizeClipboardFamily(value: string): string {
  return value.trim().replace(/^['"]|['"]$/g, "").replace(/\s+/g, " ").toLocaleLowerCase();
}

const NORMALIZED_ALIASES = new Set(
  LEGACY_INPUT_LAYOUT.clipboardFamilyNames.map(normalizeClipboardFamily),
);

export function firstRecognizedClipboardFamily(fontFamilyList: string): string | null {
  for (const family of fontFamilyList.split(",")) {
    const normalized = normalizeClipboardFamily(family);
    if (NORMALIZED_ALIASES.has(normalized)) return normalized;
  }
  return null;
}

export function guessPlainAsciiWord(text: string): PasteClassification {
  if (/^[0-9+:%.,!?-]+$/u.test(text) && /[0-9]/u.test(text)) return "english";
  if (/^[A-Z]{2,}[0-9-]*$/u.test(text)) return "english";
  // Deliberately retained as a reversible guess: Pkao is the known false-English case.
  if (/^[A-Z][a-z]{2,}$/u.test(text)) return "english";
  if (COMMON_ENGLISH_WORDS.has(text.toLocaleLowerCase())) return "english";
  return "fm";
}

function tokenizeText(
  text: string,
  classification: PasteClassification | null,
  source: LegacyPasteToken["classificationSource"],
  startIndex: number,
): LegacyPasteToken[] {
  let index = startIndex;
  return text.split(/(\s+)/u).filter(Boolean).map((part) => {
    const whitespace = /^\s+$/u.test(part);
    return {
      id: `paste-${index++}`,
      text: part,
      whitespace,
      classification: whitespace ? "english" : classification ?? guessPlainAsciiWord(part),
      classificationSource: whitespace ? "literal" : source,
    };
  });
}

function htmlRuns(html: string): readonly Readonly<{ text: string; fm: boolean | null }>[] | null {
  if (typeof DOMParser === "undefined") return null;
  const document = new DOMParser().parseFromString(html, "text/html");
  const runs: Array<{ text: string; fm: boolean | null }> = [];
  const walk = (node: Node, inherited: boolean | null) => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.nodeValue) runs.push({ text: node.nodeValue, fm: inherited });
      return;
    }
    if (!(node instanceof Element) || ["SCRIPT", "STYLE", "HEAD"].includes(node.tagName)) return;
    const styleFamilies = node.getAttribute("style")?.match(/font-family\s*:\s*([^;]+)/iu)?.[1];
    const face = node.getAttribute("face");
    const familyList = styleFamilies ?? face;
    const next = familyList === null || familyList === undefined
      ? inherited
      : firstRecognizedClipboardFamily(familyList) !== null ? true : null;
    node.childNodes.forEach((child) => walk(child, next));
  };
  walk(document.body, null);
  return runs;
}

export function createLegacyPasteProposal(
  plainText: string,
  html = "",
): LegacyPasteProposal {
  const runs = html ? htmlRuns(html) : null;
  const hasClassifiedHtml = Boolean(runs?.some((run) => run.fm !== null));
  let tokenIndex = 0;
  const tokens = hasClassifiedHtml
    ? runs!.flatMap((run) => {
        const result = tokenizeText(
          run.text,
          run.fm === null ? null : run.fm ? "fm" : "english",
          run.fm === null ? "guess" : "clipboard-font",
          tokenIndex,
        );
        tokenIndex += result.length;
        return result;
      })
    : tokenizeText(plainText, null, "guess", 0);
  return { originalPlainText: plainText, originalHtml: html, tokens };
}

export function togglePasteToken(
  proposal: LegacyPasteProposal,
  tokenId: string,
): LegacyPasteProposal {
  return {
    ...proposal,
    tokens: proposal.tokens.map((token) => token.id === tokenId && !token.whitespace
      ? { ...token, classification: token.classification === "fm" ? "english" : "fm" }
      : token),
  };
}

export function renderLegacyPasteProposal(
  proposal: LegacyPasteProposal,
): RenderedPasteProposal {
  const warnings: LegacyWarning[] = [];
  const unicodeText = proposal.tokens.map((token) => {
    if (token.whitespace || token.classification === "english") return token.text;
    const converted = fm2uni(token.text);
    warnings.push(...converted.warnings);
    return converted.unicodeText;
  }).join("");
  return { unicodeText, warnings };
}
