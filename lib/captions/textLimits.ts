export const CAPTION_TEXT_LIMITS = Object.freeze({
  codePoints: 200,
  graphemeClusters: 100,
});

export type CaptionTextMeasurement = Readonly<{
  codePoints: number;
  graphemeClusters: number;
}>;

export type CaptionTextLimitResult = Readonly<{
  valid: boolean;
  measurement: CaptionTextMeasurement;
}>;

export function measureCaptionText(text: string): CaptionTextMeasurement {
  const codePoints = Array.from(text).length;
  const segmenter = new Intl.Segmenter("si", { granularity: "grapheme" });
  const graphemeClusters = Array.from(segmenter.segment(text)).length;
  return { codePoints, graphemeClusters };
}

export function validateCaptionTextLimit(text: string): CaptionTextLimitResult {
  const measurement = measureCaptionText(text);
  return {
    valid: measurement.codePoints <= CAPTION_TEXT_LIMITS.codePoints &&
      measurement.graphemeClusters <= CAPTION_TEXT_LIMITS.graphemeClusters,
    measurement,
  };
}
