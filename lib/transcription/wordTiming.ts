export type TranscribedWord = Readonly<{ text: string; start: number; end: number }>;
export type TranscribedTiming = Readonly<{ words: readonly TranscribedWord[]; timingSource: "model" | "estimated" }>;

// Whitespace tokens match the caption document's word definition. No tolerance:
// model words must be finite, positive, non-overlapping and inside the segment.
export function resolveTranscribedWords(text: string, start: number, end: number, input: unknown): TranscribedTiming {
  const tokens = text.trim().split(/\s+/u);
  let previous = start;
  if (Array.isArray(input) && input.length === tokens.length && input.every((word, index) => {
    if (!word || typeof word !== "object") return false;
    const valid = word.text === tokens[index] && Number.isFinite(word.start) && Number.isFinite(word.end)
      && word.start >= previous && word.start >= start && word.end <= end && word.end > word.start;
    previous = word.end;
    return valid;
  })) return { words: input.map(({ text, start, end }) => ({ text, start, end })), timingSource: "model" };
  const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  const weights = tokens.map((token) => Math.max(1, [...segmenter.segment(token)].length));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let consumed = 0;
  return {
    timingSource: "estimated",
    words: tokens.map((token, index) => {
      const wordStart = start + (end - start) * consumed / total;
      consumed += weights[index];
      return { text: token, start: wordStart, end: index === tokens.length - 1 ? end : start + (end - start) * consumed / total };
    }),
  };
}
