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

  it("records the exact version-seven substitutions in sentences 1, 4, 7 and 10", () => {
    const byId = Object.fromEntries(LEGACY_GOLDEN_SENTENCES.map((sentence) => [
      sentence.id,
      sentence.expectedRuns.map((run) => run.drawingText).join(""),
    ]));

    expect(byId[1]).toContain("w¨;a");
    expect(byId[4]).toContain("´kEu flfkl=g");
    expect(byId[7]).toContain("Ôúf;a§");
    expect(byId[10]).toContain("wjqreoafoa ´k");
  });

  it("keeps all ten golden drawing runs unchanged in mapping version eight", () => {
    for (const sentence of LEGACY_GOLDEN_SENTENCES) {
      expect(uni2fm(sentence.unicode).runs.map((run) => ({
        family: run.encoding === "fm" ? "FMAbhaya" : "Inter",
        drawingText: run.drawingText,
      }))).toEqual(sentence.expectedRuns);
    }
  });
});
