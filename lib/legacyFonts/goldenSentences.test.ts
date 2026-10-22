import { describe, expect, it } from "vitest";

import { uni2fm } from "./converter";
import { LEGACY_GOLDEN_SENTENCES } from "./goldenSentences";

describe("FMAbhaya owner-approved golden sentences", () => {
  it.each(LEGACY_GOLDEN_SENTENCES)(
    "converts sentence $id into the exact confirmed drawing runs",
    ({ unicode, expectedRuns }) => {
      const converted = uni2fm(unicode);

      expect(converted.warnings).toEqual([]);
      expect(converted.runs.map((run) => ({
        family: run.encoding === "fm" ? "FMAbhaya" : "Inter",
        drawingText: run.drawingText,
      }))).toEqual(expectedRuns);
    },
  );

  it("keeps the mapping-version-three pipe key for ඳ in sentences 5 and 9", () => {
    for (const id of [5, 9]) {
      const sentence = LEGACY_GOLDEN_SENTENCES.find((entry) => entry.id === id);
      expect(sentence).toBeDefined();
      expect(uni2fm(sentence!.unicode).runs.map((run) => run.drawingText).join(""))
        .toContain("|");
    }
  });

  it("records version-six substitutions only in sentences 2, 4, 6, 8 and 10", () => {
    const changed = LEGACY_GOLDEN_SENTENCES
      .filter((sentence) => {
        const drawingText = sentence.expectedRuns.map((run) => run.drawingText).join("");
        return drawingText.includes("fï") || drawingText.includes("fõ") ||
          drawingText.includes("É") || drawingText.includes("Ñ");
      })
      .map((sentence) => sentence.id);

    expect(changed).toEqual([2, 4, 6, 8, 10]);
  });
});
