import { uni2fm } from "@/lib/legacyFonts/converter";
import type { CaptionCue } from "./document";
import { formatSrtTimestamp } from "./srt";

// windows-1252 is what the importer falls back to, so the export is its exact inverse.
// The 0x80-0x9F block is the only place it differs from Latin-1; build the reverse map from the decoder.
const HIGH_BLOCK = (() => {
  const decoder = new TextDecoder("windows-1252");
  const map = new Map<string, number>();
  for (let byte = 0x80; byte <= 0x9f; byte++) {
    const character = decoder.decode(new Uint8Array([byte]));
    if (character !== "\uFFFD") map.set(character, byte);
  }
  return map;
})();

function toWindows1252(text: string): { bytes: number[]; lossy: boolean } {
  const bytes: number[] = [];
  let lossy = false;
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0x3f;
    if (code < 0x80 || (code >= 0xa0 && code <= 0xff)) bytes.push(code);
    else if (HIGH_BLOCK.has(character)) bytes.push(HIGH_BLOCK.get(character)!);
    else {
      bytes.push(0x3f); // "?", and flag it so the caller can say so
      lossy = true;
    }
  }
  return { bytes, lossy };
}

export type FmSrtResult = Readonly<{
  bytes: Uint8Array;
  /**
   * 1-based caption numbers that cannot survive the old font: English letters (FM files cannot tell them
   * from Sinhala keystrokes, so a tool reading the file shows them as Sinhala) or characters it has no
   * glyph for (exported as "?").
   */
  lossyCaptions: readonly number[];
}>;

/** An SRT in the legacy FM Abhaya encoding, for tools that only understand the old font. */
export function serializeCaptionCuesToFmSrt(cues: readonly CaptionCue[]): FmSrtResult {
  const out: number[] = [];
  const lossyCaptions: number[] = [];
  const push = (text: string) => {
    const encoded = toWindows1252(text);
    out.push(...encoded.bytes);
    return encoded.lossy;
  };
  cues.forEach((cue, index) => {
    const converted = uni2fm(cue.text);
    const fmText = converted.runs.map((run) => run.drawingText).join("");
    const hasEnglish = converted.runs.some((run) => run.script === "latin" && /\p{L}/u.test(run.drawingText));
    const unconvertible = hasEnglish || converted.warnings.some((w) => w.code === "UNMAPPED_UNICODE" || w.code === "UNSUPPORTED_SEQUENCE" || w.code === "MISSING_FONT_KEY");
    push(`${index + 1}\n${formatSrtTimestamp(cue.startMs)} --> ${formatSrtTimestamp(cue.endMs)}\n`);
    const lossy = push(fmText);
    push("\n\n");
    if (lossy || unconvertible) lossyCaptions.push(index + 1);
  });
  return { bytes: Uint8Array.from(out), lossyCaptions };
}
