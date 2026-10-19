import type { CaptionCue } from "@/lib/captions";
import { MINIMUM_CUE_DURATION_MS, snapTimelineTime } from "@/lib/captions";

export type TimelineDragMode = "move" | "resize-start" | "resize-end";

export type TimelineDragPreview = Readonly<{
  cue: CaptionCue;
  blocked: boolean;
  snapped: boolean;
}>;

export function previewTimelineDrag(input: Readonly<{
  cues: readonly CaptionCue[];
  cueId: string;
  mode: TimelineDragMode;
  deltaMs: number;
  durationMs: number;
  zoom: number;
  playheadMs: number;
  silenceEdgesMs?: readonly number[];
  snapThresholdPx?: number;
}>): TimelineDragPreview | null {
  const sorted = [...input.cues].sort((left, right) => left.startMs - right.startMs);
  const index = sorted.findIndex((cue) => cue.id === input.cueId);
  if (index < 0) return null;
  const cue = sorted[index];
  const previousEnd = sorted[index - 1]?.endMs ?? 0;
  const nextStart = sorted[index + 1]?.startMs ?? input.durationMs;
  const neighborEdges = [previousEnd, nextStart];
  const snap = (timeMs: number) => snapTimelineTime({
    timeMs,
    zoom: input.zoom,
    thresholdPx: input.snapThresholdPx ?? 8,
    playheadMs: input.playheadMs,
    neighborEdgesMs: neighborEdges,
    durationMs: input.durationMs,
    silenceEdgesMs: input.silenceEdgesMs,
  });
  let startMs = cue.startMs;
  let endMs = cue.endMs;
  let snapped = false;
  let blocked = false;

  if (input.mode === "move") {
    const duration = cue.endMs - cue.startMs;
    const proposedStart = cue.startMs + input.deltaMs;
    const startSnap = snap(proposedStart);
    const endSnap = snap(proposedStart + duration);
    const chosen = startSnap.snapped && endSnap.snapped
      ? (Math.abs(startSnap.timeMs - proposedStart) <=
          Math.abs(endSnap.timeMs - (proposedStart + duration))
        ? { start: startSnap.timeMs, snapped: true }
        : { start: endSnap.timeMs - duration, snapped: true })
      : startSnap.snapped
        ? { start: startSnap.timeMs, snapped: true }
        : endSnap.snapped
          ? { start: endSnap.timeMs - duration, snapped: true }
          : { start: proposedStart, snapped: false };
    startMs = Math.max(previousEnd, Math.min(nextStart - duration, chosen.start));
    endMs = startMs + duration;
    snapped = chosen.snapped;
    blocked = startMs !== chosen.start;
  } else if (input.mode === "resize-start") {
    const proposed = cue.startMs + input.deltaMs;
    const result = snap(proposed);
    startMs = Math.max(
      previousEnd,
      Math.min(cue.endMs - MINIMUM_CUE_DURATION_MS, result.timeMs),
    );
    snapped = result.snapped;
    blocked = startMs !== result.timeMs;
  } else {
    const proposed = cue.endMs + input.deltaMs;
    const result = snap(proposed);
    endMs = Math.min(
      nextStart,
      Math.max(cue.startMs + MINIMUM_CUE_DURATION_MS, result.timeMs),
    );
    snapped = result.snapped;
    blocked = endMs !== result.timeMs;
  }

  startMs = Math.round(startMs);
  endMs = Math.round(endMs);
  return {
    cue: { ...cue, startMs, endMs },
    blocked,
    snapped,
  };
}
