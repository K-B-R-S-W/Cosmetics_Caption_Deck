import { expect, it } from "vitest";
import { resolveTranscribedWords } from "./wordTiming";
import { fromTranscriptionResult, PROJECT_DOCUMENT_VERSION } from "@/lib/captions/document";
it("keeps valid model timing and document provider provenance", () => {
  const words = [{ text: "Hello", start: 1, end: 1.4 }, { text: "world", start: 1.5, end: 2 }];
  const timing = resolveTranscribedWords("Hello world", 1, 2, words);
  expect(timing).toEqual({ words, timingSource: "model" });
  const [cue] = fromTranscriptionResult([{ s: 1, e: 2, t: "Hello world", ...timing }]);
  expect(cue.words.map((w) => w.timingSource)).toEqual(["provider","provider"]);
  expect([cue.startMs, cue.endMs]).toEqual([1000,2000]);
  expect(PROJECT_DOCUMENT_VERSION).toBe(17);
});
it.each([
  undefined, [], [{ text: "one", start: 0, end: 1 }],
  [{ text: "one", start: 0, end: 1 }, { text: "two", start: 0.5, end: 2 }],
  [{ text: "one", start: -1, end: 1 }, { text: "two", start: 1, end: 2 }],
  [{ text: "one", start: 0, end: 0 }, { text: "two", start: 1, end: 2 }],
  [{ text: "one", start: 0, end: 1 }, { text: "two", start: 1, end: 3 }],
])("estimates missing or invalid word timing %#", (input) => {
  expect(resolveTranscribedWords("one two",0,2,input)).toEqual({ timingSource: "estimated", words: [{ text: "one", start: 0, end: 1 }, { text: "two", start: 1, end: 2 }] });
});
it.each(["I caption", "මම සිංහල", "Hello සිංහල world"])("weights graphemes for %s without changing segment timing", (text) => {
  const timing = resolveTranscribedWords(text, 1, 4, null);
  expect(timing.timingSource).toBe("estimated");
  expect(timing.words[0].start).toBe(1);
  expect(timing.words.at(-1)?.end).toBe(4);
  expect(timing.words.every((w) => w.start >= 1 && w.end > w.start && w.end <= 4)).toBe(true);
  const [cue] = fromTranscriptionResult([{ s: 1, e: 4, t: text, ...timing }]);
  expect(cue.words.every((w) => w.timingSource === "approximate")).toBe(true);
  expect([cue.startMs, cue.endMs]).toEqual([1000,4000]);
});
