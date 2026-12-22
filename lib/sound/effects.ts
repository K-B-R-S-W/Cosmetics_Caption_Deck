/** Two short sounds made in code, so there is nothing to license: a pop for a word, a swoosh for a big moment. */
export type SoundKind = "pop" | "swoosh";
export type SoundEvent = Readonly<{ at: number; kind: SoundKind }>;

export const SOUND_SECONDS: Readonly<Record<SoundKind, number>> = { pop: 0.09, swoosh: 0.36 };

export function synthesize(kind: SoundKind, sampleRate: number): Float32Array {
  const length = Math.round(SOUND_SECONDS[kind] * sampleRate);
  const out = new Float32Array(length);
  if (kind === "pop") {
    let phase = 0;
    for (let i = 0; i < length; i += 1) {
      const p = i / length;
      phase += (2 * Math.PI * (620 - 430 * p)) / sampleRate;
      out[i] = Math.sin(phase) * 0.28 * Math.min(1, i / (sampleRate * 0.004)) * (1 - p) ** 2;
    }
    return out;
  }
  // Noise through a filter that opens as it goes. A fixed seed keeps every export the same.
  let seed = 22_222;
  let low = 0;
  for (let i = 0; i < length; i += 1) {
    const p = i / length;
    seed = (seed * 48_271) % 2_147_483_647;
    const noise = (seed / 2_147_483_647) * 2 - 1;
    low += (noise - low) * (0.02 + 0.3 * p * p);
    out[i] = low * 0.45 * Math.sin(Math.PI * p) ** 2;
  }
  return out;
}

/** Adds the sounds that overlap this block of audio into each channel, in place. */
export function mixSounds(channels: readonly Float32Array[], sampleRate: number, startSec: number, events: readonly SoundEvent[], cache: Map<SoundKind, Float32Array> = new Map()) {
  const frames = channels[0]?.length ?? 0;
  for (const event of events) {
    const offset = Math.round((event.at - startSec) * sampleRate);
    if (offset >= frames) continue;
    let sound = cache.get(event.kind);
    if (!sound) { sound = synthesize(event.kind, sampleRate); cache.set(event.kind, sound); }
    if (offset + sound.length <= 0) continue;
    for (const channel of channels) {
      for (let i = Math.max(0, -offset); i < sound.length && offset + i < frames; i += 1) {
        channel[offset + i] = Math.min(1, Math.max(-1, channel[offset + i] + sound[i]));
      }
    }
  }
}

/** For the preview: plays the events the video has just passed. */
export function createSoundPlayer() {
  let context: AudioContext | null = null;
  const buffers = new Map<SoundKind, AudioBuffer>();
  let last: number | null = null;
  return {
    tick(time: number, playing: boolean, events: readonly SoundEvent[]) {
      const previous = last;
      last = time;
      // A jump is a seek, not playback, so nothing plays for it.
      if (!playing || previous === null || time < previous || time - previous > 0.5) return;
      for (const event of events) {
        if (event.at < previous || event.at >= time) continue;
        if (typeof AudioContext === "undefined") return;
        context ??= new AudioContext();
        let buffer = buffers.get(event.kind);
        if (!buffer) {
          const data = synthesize(event.kind, context.sampleRate);
          buffer = context.createBuffer(1, data.length, context.sampleRate);
          buffer.getChannelData(0).set(data);
          buffers.set(event.kind, buffer);
        }
        const node = context.createBufferSource();
        node.buffer = buffer;
        node.connect(context.destination);
        node.start();
      }
    },
    close() { void context?.close(); context = null; },
  };
}
