import { describe, expect, it } from "vitest";

import { createProjectDocument, validateDocument } from "./document";
import {
  normalizeSrtCues,
  parseLegacyFmSrt,
  parseUnicodeSrt,
  serializeCaptionCuesToUnicodeSrt,
  srtCuesToCaptionCues,
  type ParsedSrtCue,
} from "./srt";
import { SRT_FIXTURES } from "@/tests/fixtures/srtFixtures";

const encode = (value: string) => new TextEncoder().encode(value);

describe("parseUnicodeSrt", () => {
  it("preserves Sinhala conjuncts, ZWJ, ZWNJ, mixed text, emoji and line breaks", () => {
    const texts = [
      "ක්‍රීම\u200D එක හොඳයි",
      "සිංහල\u200CEnglish ✨\nදෙවන පේළිය 😀",
    ];
    const result = parseUnicodeSrt(encode(
      `1\r\n00:00:00,000 --> 00:00:01,000\r\n${texts[0]}\r\n\r\n` +
      `9\r\n00:00:01.200 --> 00:00:02.500\r\n${texts[1]}\r\n`,
    ));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.cues.map((cue) => cue.text)).toEqual(texts);
    expect(encode(result.cues[0].text)).toEqual(encode(texts[0]));
    expect(encode(result.cues[1].text)).toEqual(encode(texts[1]));
  });

  it("preserves the dedicated Sinhala and mixed-language fixtures byte for byte", () => {
    const sinhala = parseUnicodeSrt(SRT_FIXTURES.sinhalaWithJoiners);
    const mixed = parseUnicodeSrt(SRT_FIXTURES.mixedSinhalaEnglishEmojiBomCrlf);

    expect(sinhala.ok && sinhala.cues[0].text).toBe("ක්‍රීම\u200D සහ සිංහල\u200Cපාඨය");
    expect(mixed.ok && mixed.cues[0].text).toBe("සිංහල English 😀");
  });

  it("accepts a UTF-8 BOM, CR-only lines, missing indexes and extra blanks", () => {
    const body = "\uFEFF\r\r00:00:00.000 --> 00:00:00.500\rFirst\r\r\r" +
      "42\r00:00:00,600 --> 00:00:01,000\rSecond";
    const result = parseUnicodeSrt(encode(body));

    expect(result.ok && result.cues.map((cue) => cue.text)).toEqual([
      "First",
      "Second",
    ]);
  });

  it.each([
    ["empty", SRT_FIXTURES.empty, "NO_VALID_CUES"],
    ["malformed", encode("not an srt"), "NO_VALID_CUES"],
    ["UTF-16", SRT_FIXTURES.utf16, "INVALID_UTF8"],
    ["invalid UTF-8", new Uint8Array([0xc3, 0x28]), "INVALID_UTF8"],
    ["over 1 MB", SRT_FIXTURES.oversized, "FILE_TOO_LARGE"],
  ])("returns an actionable typed error for %s input", (_name, bytes, code) => {
    const result = parseUnicodeSrt(bytes as Uint8Array);
    expect(result).toMatchObject({ ok: false, error: { code } });
    if (!result.ok) expect(result.error.message.length).toBeGreaterThan(20);
  });
});

describe("legacy FM SRT import", () => {
  it("converts explicitly selected FM source text to Unicode and records its mapping", () => {
    const parsed = parseLegacyFmSrt(encode("1\n00:00:00,000 --> 00:00:01,000\nwms skincare 20%\n"));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.source).toEqual({ fontId: "fm-abhaya", mappingVersion: 7 });
    expect(parsed.cues[0].text).toContain("අපි");
    const captions = srtCuesToCaptionCues(parsed.cues, undefined, parsed.source);
    expect(captions[0].legacyImportSource).toEqual(parsed.source);
    expect(serializeCaptionCuesToUnicodeSrt(captions)).toContain(captions[0].text);
    expect(JSON.stringify(captions)).not.toContain('"wms skincare 20%"');
  });

  it("leaves unknown legacy input visible with a warning", () => {
    const parsed = parseLegacyFmSrt(encode("1\n00:00:00,000 --> 00:00:01,000\n@\n"));
    expect(parsed.ok && parsed.cues[0].text).toBe("@");
    expect(parsed.ok && parsed.warnings).not.toHaveLength(0);
  });
});

describe("normalizeSrtCues", () => {
  const cue = (
    sourceIndex: number,
    startMs: number,
    endMs: number,
    text = `cue-${sourceIndex}`,
  ): ParsedSrtCue => ({ sourceIndex, startMs, endMs, text });

  it("sorts, trims overlaps, extends short cues and clamps the video boundary", () => {
    const result = normalizeSrtCues([
      cue(1, 1_000, 1_100),
      cue(2, 0, 800),
      cue(3, 1_350, 2_500),
    ], 2_000);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.cues).toEqual([
      cue(2, 0, 800),
      cue(1, 1_000, 1_300),
      cue(3, 1_350, 2_000),
    ]);
    expect(result.adjustedCueCount).toBe(3);
    expect(result.adjustments).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceIndex: 1, reasons: expect.arrayContaining(["SORTED_BY_START", "SHORT_EXTENDED"]) }),
      expect.objectContaining({ sourceIndex: 3, reasons: expect.arrayContaining(["CLAMPED_TO_DURATION"]) }),
    ]));
  });

  it("normalizes the overlapping, short and past-duration fixture", () => {
    const parsed = parseUnicodeSrt(SRT_FIXTURES.overlappingSub300PastDuration);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const result = normalizeSrtCues(parsed.cues, 2_000);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.adjustments.flatMap((item) => item.reasons)).toEqual(
      expect.arrayContaining([
        "OVERLAP_TRIMMED",
        "SHORT_EXTENDED",
        "CLAMPED_TO_DURATION",
      ]),
    );
  });

  it("trims an overlap at the previous cue boundary", () => {
    const result = normalizeSrtCues([
      cue(1, 0, 700),
      cue(2, 500, 1_200),
    ], 2_000);
    expect(result.ok && result.cues[1]).toMatchObject({ startMs: 700, endMs: 1_200 });
    expect(result.ok && result.adjustments[0].reasons).toContain("OVERLAP_TRIMMED");
  });

  it("merges a short cue when neither side has 300 ms of free space", () => {
    const result = normalizeSrtCues([
      cue(1, 0, 500, "first"),
      cue(2, 500, 650, "short"),
      cue(3, 650, 1_000, "third"),
    ], 1_000);
    expect(result.ok && result.cues.map((item) => item.text)).toEqual([
      "first\nshort",
      "third",
    ]);
    expect(result.ok && result.adjustments).toContainEqual({
      sourceIndex: 2,
      reasons: ["SHORT_MERGED"],
    });
  });

  it("produces stable caption IDs, approximate words and a valid document", () => {
    const normalized = normalizeSrtCues([
      cue(1, 0, 500, "hello world"),
      cue(2, 500, 1_000, "ආයුබෝවන්"),
    ], 1_000);
    expect(normalized.ok).toBe(true);
    if (!normalized.ok) return;
    let sequence = 0;
    const captions = srtCuesToCaptionCues(normalized.cues, () => `srt-${++sequence}`);

    expect(captions.map((item) => item.id)).toEqual(["srt-1", "srt-4"]);
    expect(captions.flatMap((item) => item.words).every(
      (word) => word.timingSource === "approximate",
    )).toBe(true);
    expect(validateDocument(createProjectDocument({ cues: captions }), 1_000))
      .toEqual({ valid: true, errors: [] });
  });
});
