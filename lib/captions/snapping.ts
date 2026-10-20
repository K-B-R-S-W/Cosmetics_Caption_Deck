const TIMELINE_BASE_PIXELS_PER_SECOND = 48;

export type SnapSource =
  | "playhead"
  | "neighbor"
  | "video-start"
  | "video-end"
  | "silence";

export type SnapResult = Readonly<{
  timeMs: number;
  snapped: boolean;
  source: SnapSource | null;
}>;

export function snapTimelineTime(input: Readonly<{
  timeMs: number;
  zoom: number;
  thresholdPx: number;
  playheadMs: number;
  neighborEdgesMs: readonly number[];
  durationMs: number;
  /** Extension point for waveform-derived silence boundaries in Step 14. */
  silenceEdgesMs?: readonly number[];
}>): SnapResult {
  const thresholdMs = input.thresholdPx /
    (TIMELINE_BASE_PIXELS_PER_SECOND * input.zoom) * 1_000;
  const candidates: Array<Readonly<{ timeMs: number; source: SnapSource }>> = [
    { timeMs: 0, source: "video-start" },
    { timeMs: input.durationMs, source: "video-end" },
    { timeMs: input.playheadMs, source: "playhead" },
    ...input.neighborEdgesMs.map((timeMs) => ({ timeMs, source: "neighbor" as const })),
    ...(input.silenceEdgesMs ?? []).map((timeMs) => ({ timeMs, source: "silence" as const })),
  ];
  const closest = candidates.sort(
    (left, right) =>
      Math.abs(left.timeMs - input.timeMs) - Math.abs(right.timeMs - input.timeMs),
  )[0];
  return closest && Math.abs(closest.timeMs - input.timeMs) <= thresholdMs
    ? { timeMs: closest.timeMs, snapped: true, source: closest.source }
    : { timeMs: input.timeMs, snapped: false, source: null };
}
