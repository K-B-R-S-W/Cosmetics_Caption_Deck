export const WAVEFORM_PEAKS_FORMAT_VERSION = 1 as const;
export const WAVEFORM_SAMPLE_RATE = 4_000;
export const WAVEFORM_BUCKETS_PER_SECOND = 20;
export const WAVEFORM_MAX_BUCKETS = 8_192;

// Values at or below 2.5% full-scale are treated as silence. A region must
// remain below that threshold for 400 ms so short pauses do not attract snaps.
export const SILENCE_AMPLITUDE_THRESHOLD = 0.025;
export const SILENCE_MIN_DURATION_MS = 400;

export type WaveformPeaks = Readonly<{
  formatVersion: typeof WAVEFORM_PEAKS_FORMAT_VERSION;
  durationMs: number;
  sampleRate: number;
  bucketCount: number;
  /** Interleaved minimum and maximum values: [min0, max0, min1, max1, ...]. */
  values: Float32Array;
}>;

export type SilenceRegion = Readonly<{
  startMs: number;
  endMs: number;
}>;

export function waveformBucketCount(durationMs: number): number {
  return Math.min(
    WAVEFORM_MAX_BUCKETS,
    Math.max(1, Math.ceil(durationMs / 1_000 * WAVEFORM_BUCKETS_PER_SECOND)),
  );
}

export function downsamplePeaks(
  samples: Float32Array,
  durationMs: number,
  bucketCount = waveformBucketCount(durationMs),
): Float32Array {
  if (!Number.isFinite(durationMs) || durationMs <= 0 || bucketCount < 1) {
    throw new TypeError("Waveform duration and bucket count must be positive.");
  }
  const values = new Float32Array(bucketCount * 2);
  if (samples.length === 0) return values;
  for (let bucket = 0; bucket < bucketCount; bucket += 1) {
    const start = Math.floor(bucket * samples.length / bucketCount);
    const end = Math.max(start + 1, Math.floor((bucket + 1) * samples.length / bucketCount));
    let minimum = 1;
    let maximum = -1;
    for (let index = start; index < Math.min(end, samples.length); index += 1) {
      const value = Math.max(-1, Math.min(1, samples[index]));
      minimum = Math.min(minimum, value);
      maximum = Math.max(maximum, value);
    }
    values[bucket * 2] = minimum === 1 && maximum === -1 ? 0 : minimum;
    values[bucket * 2 + 1] = minimum === 1 && maximum === -1 ? 0 : maximum;
  }
  return values;
}

export function detectSilenceRegions(
  peaks: Pick<WaveformPeaks, "durationMs" | "bucketCount" | "values">,
  threshold = SILENCE_AMPLITUDE_THRESHOLD,
  minimumDurationMs = SILENCE_MIN_DURATION_MS,
): SilenceRegion[] {
  if (peaks.bucketCount <= 0 || peaks.values.length < peaks.bucketCount * 2) return [];
  const bucketDurationMs = peaks.durationMs / peaks.bucketCount;
  const regions: SilenceRegion[] = [];
  let startBucket: number | null = null;
  const close = (endBucket: number) => {
    if (startBucket === null) return;
    const startMs = startBucket * bucketDurationMs;
    const endMs = endBucket * bucketDurationMs;
    if (endMs - startMs >= minimumDurationMs) regions.push({ startMs, endMs });
    startBucket = null;
  };
  for (let bucket = 0; bucket < peaks.bucketCount; bucket += 1) {
    const amplitude = Math.max(
      Math.abs(peaks.values[bucket * 2]),
      Math.abs(peaks.values[bucket * 2 + 1]),
    );
    if (amplitude <= threshold) {
      if (startBucket === null) startBucket = bucket;
    } else {
      close(bucket);
    }
  }
  close(peaks.bucketCount);
  return regions;
}

export function silenceEdges(regions: readonly SilenceRegion[]): number[] {
  return regions.flatMap((region) => [region.startMs, region.endMs]);
}

