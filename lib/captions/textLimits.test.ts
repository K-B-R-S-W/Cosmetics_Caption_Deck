import { describe, expect, it } from "vitest";

import {
  captionTextLimitWarning,
  findCaptionTextLimitFlags,
  getCaptionExportBlock,
  parseCaptionTime,
  proposeLongCaptionSplit,
} from "./textLimits";
import type { CaptionCue } from "./document";

describe("caption text limit flags", () => {
  it("flags only over-limit cues with measured counts and never changes text", () => {
    const overLimitText = "A".repeat(101);
    const cues = [
      { id: "normal", text: "Normal cue" },
      { id: "flagged", text: overLimitText },
    ];

    const flags = findCaptionTextLimitFlags(cues);

    expect(flags).toEqual([{
      cueId: "flagged",
      codePoints: 101,
      graphemeClusters: 101,
    }]);
    expect(cues[1].text).toBe(overLimitText);
    expect(captionTextLimitWarning(flags[0])).toContain("101 characters");
    expect(captionTextLimitWarning(flags[0])).toContain("limit is 100");
  });

  it("unblocks export eligibility as soon as the flagged text is shortened", () => {
    const cues = [{ id: "flagged", text: "A".repeat(101) }];
    expect(getCaptionExportBlock(cues)).toMatchObject({ blocked: true });

    const fixed = [{ ...cues[0], text: "Short enough" }];
    expect(getCaptionExportBlock(fixed)).toEqual({ blocked: false, flags: [] });
  });
});

describe("caption time parsing", () => {
  it.each([
    ["12.345", 12_345],
    ["1:02.345", 62_345],
    [" 1:02,345 ", 62_345],
  ])("parses %s", (value, milliseconds) => {
    expect(parseCaptionTime(value)).toEqual({ ok: true, milliseconds });
  });

  it.each(["", "text", "1:62", "-1", "1:2:3"])("rejects %j", (value) => {
    expect(parseCaptionTime(value).ok).toBe(false);
  });
});

function longCue(text: string, timingSource: "approximate" | "provider" = "provider"): CaptionCue {
  const tokens = text.trim().split(/\s+/u);
  return {
    id: "long",
    startMs: 1_000,
    endMs: 11_000,
    text,
    words: tokens.map((token, index) => ({
      id: `word-${index}`,
      text: token,
      startMs: 1_000 + index * (10_000 / tokens.length),
      endMs: 1_000 + (index + 1) * (10_000 / tokens.length),
      timingSource,
    })),
  };
}

describe("long-caption split proposals", () => {
  it.each([
    "ක්‍රියාත්මකව පාර්ලිමේන්තුව ".repeat(12).trim(),
    "balanced English caption words ".repeat(14).trim(),
    "සිංහල mixed English 2026 words ".repeat(13).trim(),
  ])("splits on word boundaries without changing or reordering text", (text) => {
    const result = proposeLongCaptionSplit(longCue(text));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pieces.map((piece) => piece.text).join("")).toBe(text);
    expect(result.pieces.every((piece) => piece.startMs >= 1_000 && piece.endMs <= 11_000)).toBe(true);
    expect(result.pieces.every((piece, index) =>
      index === 0 || piece.startMs >= result.pieces[index - 1].endMs
    )).toBe(true);
  });

  it.each(["approximate", "provider"] as const)("uses %s word timing", (timingSource) => {
    const result = proposeLongCaptionSplit(longCue("word ".repeat(115).trim(), timingSource));
    expect(result.ok).toBe(true);
  });

  it("leaves a single over-long word unchanged", () => {
    const text = "ක".repeat(101);
    const result = proposeLongCaptionSplit(longCue(text));
    expect(result).toMatchObject({ ok: false, reason: "WORD_TOO_LONG" });
  });

  it("reports 115 graphemes rather than UTF-16 length", () => {
    const text = "😀".repeat(115);
    const flag = findCaptionTextLimitFlags([{ id: "emoji", text }])[0];
    expect(flag).toMatchObject({ graphemeClusters: 115, codePoints: 115 });
    expect(text.length).toBe(230);
    expect(captionTextLimitWarning(flag)).toContain("115 characters");
  });
});
