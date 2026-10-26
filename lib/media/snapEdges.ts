import type { WaveformPeaks } from "./waveform";

export const SPEECH_EDGE_CONSTANTS = Object.freeze({
  // Speech must cross the higher threshold to open, preventing noise chatter.
  enterAmplitude: 0.04,
  // It may fall to this lower threshold before a silence can close the region.
  exitAmplitude: 0.025,
  // Require 300 ms below the exit threshold before emitting a speech end.
  minimumSilenceMs: 300,
});

const cache = new WeakMap<object, readonly number[]>();

export function deriveSpeechEdges(
  peaks: Pick<WaveformPeaks, "durationMs" | "bucketCount" | "values">,
  mediaIdentity: object = peaks,
): readonly number[] {
  const cached = cache.get(mediaIdentity);
  if (cached) return cached;
  if (!Number.isFinite(peaks.durationMs) || peaks.durationMs <= 0 ||
      peaks.bucketCount <= 0 || peaks.values.length < peaks.bucketCount * 2) {
    cache.set(mediaIdentity, []);
    return [];
  }
  const bucketMs = peaks.durationMs / peaks.bucketCount;
  const minimumSilentBuckets = Math.max(1,
    Math.ceil(SPEECH_EDGE_CONSTANTS.minimumSilenceMs / bucketMs));
  const edges: number[] = [];
  let speaking = false;
  let silentBuckets = 0;
  for (let index = 0; index < peaks.bucketCount; index += 1) {
    const amplitude = Math.max(
      Math.abs(peaks.values[index * 2]),
      Math.abs(peaks.values[index * 2 + 1]),
    );
    if (!speaking && amplitude >= SPEECH_EDGE_CONSTANTS.enterAmplitude) {
      speaking = true;
      silentBuckets = 0;
      edges.push(Math.round(index * bucketMs));
      continue;
    }
    if (!speaking) continue;
    if (amplitude <= SPEECH_EDGE_CONSTANTS.exitAmplitude) {
      silentBuckets += 1;
      if (silentBuckets >= minimumSilentBuckets) {
        const firstSilent = index - silentBuckets + 1;
        edges.push(Math.round(firstSilent * bucketMs));
        speaking = false;
        silentBuckets = 0;
      }
    } else {
      silentBuckets = 0;
    }
  }
  if (speaking) edges.push(Math.round(peaks.durationMs));
  const result = Object.freeze([...new Set(edges)].sort((left, right) => left - right));
  cache.set(mediaIdentity, result);
  return result;
}
