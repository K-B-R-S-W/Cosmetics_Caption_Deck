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

export type CaptionTextLimitFlag = CaptionTextMeasurement & Readonly<{
  cueId: string;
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

export function findCaptionTextLimitFlags(
  cues: readonly Readonly<{ id: string; text: string }>[],
): readonly CaptionTextLimitFlag[] {
  return cues.flatMap((cue) => {
    const result = validateCaptionTextLimit(cue.text);
    return result.valid ? [] : [{ cueId: cue.id, ...result.measurement }];
  });
}

export function captionTextLimitWarning(flag: CaptionTextLimitFlag): string {
  return `This caption has ${flag.codePoints} Unicode code points and ${flag.graphemeClusters} grapheme clusters. Shorten it to ${CAPTION_TEXT_LIMITS.codePoints} code points and ${CAPTION_TEXT_LIMITS.graphemeClusters} grapheme clusters, or split it, before export.`;
}

export function getCaptionExportBlock(
  cues: readonly Readonly<{ id: string; text: string }>[],
): Readonly<{ blocked: false; flags: readonly [] }> |
  Readonly<{ blocked: true; flags: readonly CaptionTextLimitFlag[]; message: string }> {
  const flags = findCaptionTextLimitFlags(cues);
  if (flags.length === 0) return { blocked: false, flags: [] };
  return {
    blocked: true,
    flags,
    message: `${flags.length} caption${flags.length === 1 ? " is" : "s are"} over the editor text limit. Shorten or split the flagged caption${flags.length === 1 ? "" : "s"} before export.`,
  };
}
