import { describe, expect, it } from "vitest";
import { serializeCaptionCuesToFmSrt } from "./fmSrt";
import { parseLegacyFmSrt } from "./srt";
import type { CaptionCue } from "./document";

const cue = (id: string, startMs: number, endMs: number, text: string): CaptionCue => ({ id, startMs, endMs, text, words: [] });
const SENTENCES = ["ආයුබෝවන්", "ඔබට සුබ උදෑසනක්", "කොස්මැටික්ස් ලංකා"];

describe("FM Abhaya SRT export", () => {
  it("round-trips Sinhala through the importer back to the same Unicode text and timing", () => {
    const cues = SENTENCES.map((text, i) => cue(`c${i}`, i * 2000 + 500, i * 2000 + 1900, text));
    const { bytes, lossyCaptions } = serializeCaptionCuesToFmSrt(cues);
    expect(lossyCaptions).toEqual([]);
    const parsed = parseLegacyFmSrt(bytes);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.cues.map((c) => c.text.normalize("NFC"))).toEqual(SENTENCES.map((t) => t.normalize("NFC")));
    expect(parsed.cues.map((c) => [c.startMs, c.endMs])).toEqual(cues.map((c) => [c.startMs, c.endMs]));
    expect(parsed.warnings).toEqual([]);
  });

  it("flags captions with English letters, because an FM file cannot tell them from Sinhala keys", () => {
    const { lossyCaptions } = serializeCaptionCuesToFmSrt([cue("a", 0, 1000, SENTENCES[0]), cue("b", 1000, 2000, "Cosmetics.lk හි ඔබව සාදරයෙන්"), cue("c", 2000, 3000, "12:30 !!")]);
    expect(lossyCaptions).toEqual([2]);
  });

  it("writes a legacy character as one byte, not UTF-8", () => {
    const { bytes } = serializeCaptionCuesToFmSrt([cue("a", 0, 1000, "caf\u00e9")]);
    expect([...bytes]).toContain(0xe9);
    expect(() => new TextDecoder("utf-8", { fatal: true }).decode(bytes)).toThrow();
  });

  it("numbers captions from 1 and ends with a blank line", () => {
    const text = new TextDecoder("windows-1252").decode(serializeCaptionCuesToFmSrt([cue("a", 0, 1000, "Hi"), cue("b", 1000, 2000, "There")]).bytes);
    expect(text).toBe("1\n00:00:00,000 --> 00:00:01,000\nHi\n\n2\n00:00:01,000 --> 00:00:02,000\nThere\n\n");
  });

  it("says which captions have something the old font cannot draw, and still exports them", () => {
    const { bytes, lossyCaptions } = serializeCaptionCuesToFmSrt([cue("a", 0, 1000, "ආයුබෝවන්"), cue("b", 1000, 2000, "ok 😀 end")]);
    expect(lossyCaptions).toEqual([2]);
    expect(new TextDecoder("windows-1252").decode(bytes)).toContain("ok ? end");
  });

  it("exports nothing for no captions", () => {
    expect(serializeCaptionCuesToFmSrt([]).bytes.length).toBe(0);
  });
});
