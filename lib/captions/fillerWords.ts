import type { CaptionCue } from "./document";

export type FillerKind = "sounds" | "phrases" | "sinhala";

export const FILLER_KINDS: ReadonlyArray<Readonly<{ id: FillerKind; label: string; example: string }>> = [
  { id: "sounds", label: "Hesitation sounds", example: "um, uh, er, hmm" },
  { id: "phrases", label: "Filler phrases", example: "you know, I mean" },
  { id: "sinhala", label: "Sinhala fillers", example: "ඉතින්, හ්ම්" },
];

// A word edge that also understands Sinhala vowel signs (combining marks), which \b does not.
const START = "(?<![\\p{L}\\p{M}\\p{N}'’])";
const END = "(?![\\p{L}\\p{M}\\p{N}'’])";
// Hesitations are stretched in speech ("ummm", "uhh"), so each letter may repeat.
const PATTERNS: Record<FillerKind, string[]> = {
  sounds: ["u+h*m+", "u+h+", "e+r+m*", "h+m+", "m{2,}", "a+h+"],
  phrases: ["you\\s+know", "i\\s+mean"],
  sinhala: ["ඉතින්", "හ්ම්+", "ආහ්"],
};

function filler(kinds: readonly FillerKind[]): RegExp | null {
  const parts = kinds.flatMap((kind) => PATTERNS[kind]);
  if (parts.length === 0) return null;
  return new RegExp(`${START}(?:${parts.join("|")})${END}[,;.…]*`, "giu");
}

function tidy(text: string): string {
  return text
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([,.!?;…])/g, "$1")
    .replace(/([,;])(?:\s*[,;])+/g, "$1")
    .replace(/^[\s,;.…]+/, "")
    .replace(/\s*[,;]+\s*$/, "")
    .trim();
}

export function stripFillerText(text: string, kinds: readonly FillerKind[]): { text: string; removed: string[] } {
  const pattern = filler(kinds);
  if (!pattern) return { text, removed: [] };
  const removed: string[] = [];
  // A filler followed by a sentence end ("so, um.") must keep the full stop.
  const stripped = text
    .split("\n")
    .map((line) => {
      const next = line.replace(pattern, (match) => {
        removed.push(match.replace(/[,;.…]+$/u, ""));
        return /[.…]$/u.test(match) ? "." : "";
      });
      const cleaned = tidy(next);
      const firstWasRemoved = next !== line && /^\p{Lu}/u.test(line) && /^\p{Ll}/u.test(cleaned);
      return firstWasRemoved ? cleaned.replace(/^\p{Ll}/u, (letter) => letter.toLocaleUpperCase("en")) : cleaned;
    })
    .join("\n");
  return { text: stripped, removed };
}

export type FillerChange = Readonly<{
  cueId: string;
  before: string;
  after: string;
  removed: readonly string[];
  /** Nothing is left once the fillers go, so the whole caption would be deleted. */
  emptied: boolean;
}>;

export function planFillerRemoval(cues: readonly CaptionCue[], kinds: readonly FillerKind[]): FillerChange[] {
  const changes: FillerChange[] = [];
  for (const cue of cues) {
    const result = stripFillerText(cue.text, kinds);
    if (result.removed.length === 0 || result.text === cue.text) continue;
    changes.push({
      cueId: cue.id,
      before: cue.text,
      after: result.text,
      removed: result.removed,
      emptied: result.text.replace(/[\s.,;…!?]/gu, "") === "",
    });
  }
  return changes;
}
