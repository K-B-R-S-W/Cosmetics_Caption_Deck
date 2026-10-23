import { describe, expect, it } from "vitest";

import {
  captionTextLimitWarning,
  findCaptionTextLimitFlags,
  getCaptionExportBlock,
} from "./textLimits";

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
    expect(captionTextLimitWarning(flags[0])).toContain("101 Unicode code points");
    expect(captionTextLimitWarning(flags[0])).toContain("split it, before export");
  });

  it("unblocks export eligibility as soon as the flagged text is shortened", () => {
    const cues = [{ id: "flagged", text: "A".repeat(101) }];
    expect(getCaptionExportBlock(cues)).toMatchObject({ blocked: true });

    const fixed = [{ ...cues[0], text: "Short enough" }];
    expect(getCaptionExportBlock(fixed)).toEqual({ blocked: false, flags: [] });
  });
});
