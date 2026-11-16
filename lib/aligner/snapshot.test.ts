import { describe, expect, it } from "vitest";

import type { TranscriptionCaption } from "@/lib/captions/document";
import { fromTranscriptionResult } from "@/lib/captions/document";

import { alignmentWordId, buildWordSnapshot } from "./snapshot";

function words(captions: readonly TranscriptionCaption[]) {
  return fromTranscriptionResult(captions).flatMap((cue) =>
    cue.words.map((word) => word.text)
  );
}

function editorWords(captions: readonly TranscriptionCaption[]) {
  return fromTranscriptionResult(captions).flatMap((cue) =>
    cue.words.map((word) => ({ id: word.id, text: word.text }))
  );
}

const cases: ReadonlyArray<Readonly<{ name: string; captions: TranscriptionCaption[] }>> = [
  {
    name: "model timed",
    captions: [{
      s: 0,
      e: 2,
      t: "The Ordinary Glycolic Toner",
      timingSource: "model",
      words: [
        { text: "The", start: 0.1, end: 0.2 },
        { text: "Ordinary", start: 0.2, end: 0.7 },
        { text: "Glycolic", start: 0.7, end: 1.2 },
        { text: "Toner", start: 1.2, end: 1.8 },
      ],
    }],
  },
  {
    name: "estimated",
    captions: [{
      s: 1,
      e: 4,
      t: "  Sinhala බ්‍රෑන්ඩ්  එකද? ",
      timingSource: "estimated",
    }],
  },
  {
    name: "mixed timing sources with punctuation",
    captions: [
      { s: 0, e: 1, t: "Hello, world!", timingSource: "model", words: [{ text: "Hello,", start: 0, end: 0.4 }, { text: "world!", start: 0.4, end: 0.9 }] },
      { s: 1.1, e: 2.5, t: "එකද? Yes.", timingSource: "estimated" },
    ],
  },
];

describe("buildWordSnapshot", () => {
  it.each(cases)("matches the editor's word sequence for $name", ({ captions }) => {
    const snapshot = buildWordSnapshot(captions);
    expect(snapshot.map((word) => word.text)).toEqual(words(captions));
    expect(snapshot).toEqual(editorWords(captions));
    for (const word of snapshot) {
      expect(word.id).toMatch(/^c[1-9]\d*w[1-9]\d*$/);
    }
    expect(new Set(snapshot.map((word) => word.id)).size).toBe(snapshot.length);
  });

  it("uses one-based positional ids", () => {
    expect(alignmentWordId(0, 0)).toBe("c1w1");
    expect(alignmentWordId(2, 4)).toBe("c3w5");
    expect(buildWordSnapshot(cases[0].captions).map((word) => word.id)).toEqual([
      "c1w1", "c1w2", "c1w3", "c1w4",
    ]);
  });

  it("does not invent words for blank captions", () => {
    expect(buildWordSnapshot([{ s: 0, e: 1, t: "   ", timingSource: "estimated" }])).toEqual([]);
  });
});
