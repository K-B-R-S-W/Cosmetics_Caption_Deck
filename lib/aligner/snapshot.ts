import type { TranscriptionCaption } from "@/lib/captions/document";

export type AlignmentWordSnapshot = Readonly<{ id: string; text: string }>;

export function alignmentWordId(
  captionIndex: number,
  wordIndex: number,
): string {
  return `c${captionIndex + 1}w${wordIndex + 1}`;
}

function tokens(text: string): string[] {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/u) : [];
}

/**
 * Builds the same flat word list the editor derives in
 * `fromTranscriptionResult`: whitespace tokens in caption order, ids by
 * position. The server never changes the stored result_document.
 */
export function buildWordSnapshot(
  captions: readonly TranscriptionCaption[],
): AlignmentWordSnapshot[] {
  const snapshot: AlignmentWordSnapshot[] = [];
  captions.forEach((caption, captionIndex) => {
    tokens(caption.t).forEach((text, wordIndex) => {
      snapshot.push({ id: alignmentWordId(captionIndex, wordIndex), text });
    });
  });
  return snapshot;
}
