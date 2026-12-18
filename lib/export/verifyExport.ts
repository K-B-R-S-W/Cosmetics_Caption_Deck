import { BlobSource, EncodedPacketSink, Input, MP4, WEBM, type EncodedPacket, type InputTrack, type Rotation } from "mediabunny";
import { checkExportAbort, exportAwait, ExportError, safeExportError } from "./exportErrors";

// Numeric timing records only; never keep decoded frames or a second full file buffer.
export const MAX_VERIFICATION_FRAMES = 100_000;
const MAX_PACKET_BYTES = 16 * 1024 * 1024;
const TIMESTAMP_TOLERANCE_SECONDS = 0.002;

export function verificationTimeoutMs(durationSec: number): number {
  return Math.max(15_000, 5_000 + durationSec * 500);
}

export type FrameTiming = Readonly<{ timestamp: number; duration: number }>;
export type VerifiedExport = Readonly<{ blob: Blob; verified: true }>;
export type ExpectedExport = Readonly<{
  width: number;
  height: number;
  codedWidth: number;
  codedHeight: number;
  rotation: Rotation;
  durationSec: number;
  frames: readonly FrameTiming[];
  audioCodec: string | null;
  /** Null when the audio was re-encoded, so no source packet count applies. */
  audioPacketsCopied: number | null;
  /** Defaults to the normal MP4 with H.264. */
  container?: "mp4" | "webm";
  videoCodec?: "avc" | "vp9";
}>;

function requireVerified(condition: boolean): asserts condition {
  if (!condition) throw new ExportError("VERIFICATION_FAILED");
}

/** Read back the actual finalized Blob. This proves structure/timing, not decoded pixels or audible fidelity. */
export async function verifyExport(blob: Blob, expected: ExpectedExport, signal?: AbortSignal): Promise<VerifiedExport> {
  checkExportAbort(signal);
  let input: Input | undefined;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  const budget = new AbortController();
  const dispose = () => {
    if (input && !disposed) {
      disposed = true;
      try { input.dispose(); } catch { /* Do not expose parser errors or mask cancellation. */ }
    }
  };
  const cancel = () => budget.abort();
  const wait = <T,>(operation: () => Promise<T>) => exportAwait(operation, budget.signal);
  let stop!: () => void;
  const stopped = new Promise<never>((_resolve, reject) => {
    stop = () => { dispose(); reject(new ExportError(signal?.aborted ? "CANCELLED" : timedOut ? "VERIFICATION_TIMEOUT" : "VERIFICATION_FAILED")); };
  });
  budget.signal.addEventListener("abort", stop, { once: true });
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    requireVerified(blob.size > 0 && expected.frames.length > 0 && expected.frames.length <= MAX_VERIFICATION_FRAMES);
    requireVerified(Number.isFinite(expected.durationSec) && expected.durationSec > 0);
    input = new Input({ source: new BlobSource(blob, { maxCacheSize: 2 * 1024 * 1024, useStreamReader: false }), formats: [expected.container === "webm" ? WEBM : MP4] });
    timer = setTimeout(() => { timedOut = true; cancel(); }, verificationTimeoutMs(expected.durationSec));
    const inspect = async (): Promise<VerifiedExport> => {
      requireVerified(await wait(() => input!.canRead()));
      requireVerified(await wait(() => input!.getFormat()) === (expected.container === "webm" ? WEBM : MP4));
      const videos = await wait(() => input!.getVideoTracks());
      const audios = await wait(() => input!.getAudioTracks());
      requireVerified(videos.length === 1 && audios.length === (expected.audioCodec === null ? 0 : 1));
      const video = videos[0];
      requireVerified(await wait(() => video.getCodec()) === (expected.videoCodec ?? "avc"));
      requireVerified(await wait(() => video.getCodedWidth()) === expected.codedWidth);
      requireVerified(await wait(() => video.getCodedHeight()) === expected.codedHeight);
      requireVerified(await wait(() => video.getDisplayWidth()) === expected.width);
      requireVerified(await wait(() => video.getDisplayHeight()) === expected.height);
      requireVerified(await wait(() => video.getRotation()) === expected.rotation);
      const firstFrameDuration = expected.frames[0].duration;
      requireVerified(Number.isFinite(firstFrameDuration) && firstFrameDuration > 0);
      const duration = await wait(() => input!.computeDuration());
      requireVerified(Number.isFinite(duration) && Math.abs(duration - expected.durationSec) <= Math.max(0.1, firstFrameDuration));

      // Read one packet at a time, without the sink iterator's adaptive prefetch.
      // Reading payloads also detects truncated mdat data; retain numeric video timing only.
      const scan = async (track: InputTrack, collectTiming: boolean): Promise<{ count: number; frames: FrameTiming[] }> => {
        const sink = new EncodedPacketSink(track);
        const frames: FrameTiming[] = [];
        let count = 0;
        let packet = await wait(() => sink.getFirstPacket());
        while (packet) {
          checkExportAbort(budget.signal);
          requireVerified(++count <= MAX_VERIFICATION_FRAMES);
          requireVerified(Number.isFinite(packet.timestamp) && Number.isFinite(packet.duration) && packet.duration > 0);
          requireVerified(packet.byteLength > 0 && packet.byteLength <= MAX_PACKET_BYTES && packet.data.byteLength === packet.byteLength);
          if (collectTiming) frames.push({ timestamp: packet.timestamp, duration: packet.duration });
          const previous: EncodedPacket = packet;
          packet = await wait(() => sink.getNextPacket(previous));
        }
        requireVerified(count > 0);
        return { count, frames };
      };
      const actual = await wait(() => scan(video, true));
      requireVerified(actual.count === expected.frames.length);
      const sourceFrames = [...expected.frames].sort((a, b) => a.timestamp - b.timestamp);
      actual.frames.sort((a, b) => a.timestamp - b.timestamp);
      for (let index = 0; index < sourceFrames.length; index++) {
        checkExportAbort(budget.signal);
        const source = sourceFrames[index];
        const output = actual.frames[index];
        requireVerified(Number.isFinite(source.timestamp) && Number.isFinite(source.duration) && source.duration > 0);
        requireVerified(Math.abs(output.timestamp - source.timestamp) <= TIMESTAMP_TOLERANCE_SECONDS);
        requireVerified(Math.abs(output.duration - source.duration) <= TIMESTAMP_TOLERANCE_SECONDS);
      }
      if (expected.audioCodec !== null) {
        requireVerified(await wait(() => audios[0].getCodec()) === expected.audioCodec);
        const audio = await wait(() => scan(audios[0], false));
        requireVerified(expected.audioPacketsCopied === null || audio.count === expected.audioPacketsCopied);
      }
      checkExportAbort(budget.signal);
      return { blob, verified: true };
    };
    const result = await Promise.race([inspect(), stopped]);
    checkExportAbort(signal);
    return result;
  } catch (error) {
    const safe = safeExportError(error, signal);
    if (signal?.aborted || safe.code === "OUT_OF_MEMORY") throw safe;
    if (timedOut) throw new ExportError("VERIFICATION_TIMEOUT");
    throw new ExportError("VERIFICATION_FAILED");
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
    budget.signal.removeEventListener("abort", stop);
    dispose();
  }
}
