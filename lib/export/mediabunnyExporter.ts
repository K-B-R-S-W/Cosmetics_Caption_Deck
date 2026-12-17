import {
  Input,
  ALL_FORMATS,
  BlobSource,
  VideoSampleSink,
  AudioSampleSink,
  AudioSampleSource,
  EncodedPacketSink,
  EncodedAudioPacketSource,
  Output,
  Mp4OutputFormat,
  BufferTarget,
  CanvasSource,
  canEncodeAudio,
  canEncodeVideo,
  type AudioCodec,
  type Rotation,
} from "mediabunny";
import { paintFrame, RenderCaption, RenderStyle } from "../renderer/canvasRenderer";
import { ensureFontsLoaded, ensureRenderingFontsLoaded } from "../fonts/fontLoader";
import {
  bitrateForExport,
  computeExportDimensions,
  type ExportQuality,
  type ExportResolution,
} from "./exportOptions";

import { checkExportAbort, exportAwait, ExportError, safeExportError } from "./exportErrors";
import { MAX_VERIFICATION_FRAMES, verifyExport, type FrameTiming, type VerifiedExport } from "./verifyExport";

export type ExportStage = "Preparing" | "Encoding" | "Finalizing" | "Verifying" | "Done";

export interface ExportProgress {
  stage: ExportStage;
  percent: number;
  frame: number;
  totalFrames?: number;
  speedMultiplier?: number;
  fps?: number;
}

export interface ExportResult extends VerifiedExport {
  audioPacketsCopied: number;
  audioTrackFound: boolean;
  audioWarning?: string;
  /** Codec of the audio in the exported file. */
  audioCodec: string | null;
  /** True when non-AAC source audio was re-encoded to AAC. */
  audioConverted: boolean;
  durationSec: number;
  frameCount: number;
  elapsedSec: number;
  verifyMs: number;
  speedMultiplier: number;
  outputWidth: number;
  outputHeight: number;
  bitrate: number;
  rotation: Rotation;
}

const CONVERTED_AUDIO_BITRATE = 192_000;

async function shouldConvertToAac(
  track: NonNullable<Awaited<ReturnType<Input["getPrimaryAudioTrack"]>>>,
): Promise<boolean> {
  if (track.codec === "aac") return false;
  try {
    return await track.canDecode() && await canEncodeAudio("aac", {
      numberOfChannels: await track.getNumberOfChannels(),
      sampleRate: await track.getSampleRate(),
      bitrate: CONVERTED_AUDIO_BITRATE,
    });
  } catch {
    // Fall back to copying the source audio untouched.
    return false;
  }
}

export function assertSourceAudioPreserved(input: Readonly<{
  audioTrackFound: boolean;
  audioPacketsCopied: number;
  audioWarning?: string;
}>): void {
  if (
    input.audioTrackFound &&
    (input.audioPacketsCopied === 0 || Boolean(input.audioWarning))
  ) {
    throw new ExportError("AUDIO_PRESERVATION_FAILED");
  }
}

export interface ExportOptions {
  videoFile: File;
  captions: RenderCaption[];
  style: RenderStyle;
  resolution?: ExportResolution;
  quality?: ExportQuality;
  signal?: AbortSignal;
  onProgress?: (progress: ExportProgress) => void;
}

export async function exportCaptionedMp4({
  videoFile,
  captions,
  style,
  resolution = "original",
  quality = "high",
  signal,
  onProgress,
}: ExportOptions): Promise<ExportResult> {
  let input: Input | undefined;
  let output: Output | undefined;
  let canvasSource: CanvasSource | undefined;
  let audioSource: EncodedAudioPacketSource | AudioSampleSource | undefined;
  let convertAudio = false;
  let audioClosed = false;
  let canvasClosed = false;
  let isFinalized = false;
  let disposed = false;
  let verificationStarted: number | undefined;
  const canvases: HTMLCanvasElement[] = [];
  const disposeInput = () => {
    if (input && !disposed) { disposed = true; input.dispose(); }
  };
  const wait = <T,>(operation: () => Promise<T>) => exportAwait(operation, signal);
  let percent = 0;
  let frameCount = 0;
  const t0 = performance.now();
  const progress = (stage: ExportStage, next = percent, speedMultiplier?: number, fps?: number) => {
    checkExportAbort(signal);
    percent = Math.max(percent, Math.min(100, next));
    onProgress?.({ stage, percent, frame: frameCount, speedMultiplier, fps });
  };
  try {
    progress("Preparing", 0);
    input = new Input({ source: new BlobSource(videoFile), formats: ALL_FORMATS });
    signal?.addEventListener("abort", disposeInput, { once: true });
    const videoTrack = await wait(() => input!.getPrimaryVideoTrack());
    if (!videoTrack) throw new ExportError("MISSING_TRACK");
    const audioTrack = await wait(() => input!.getPrimaryAudioTrack());
    const durationSec = await wait(() => input!.computeDuration());
    const sourceWidth = await wait(() => videoTrack.getDisplayWidth());
    const sourceHeight = await wait(() => videoTrack.getDisplayHeight());
    const rotation = await wait(() => videoTrack.getRotation());
    const { width, height } = computeExportDimensions(sourceWidth, sourceHeight, resolution);
    const codedDimensions = encodedDimensionsForRotation(width, height, rotation);
    const bitrate = bitrateForExport(width, height, quality);
    if (!await wait(() => videoTrack.canDecode())) throw new ExportError("UNSUPPORTED_DECODER");
    if (!await wait(() => canEncodeVideo("avc", { ...codedDimensions, bitrate }))) {
      throw new ExportError("UNSUPPORTED_ENCODER");
    }
    await wait(() => ensureFontsLoaded());
    for (const renderStyle of [style, ...captions.map(caption => caption.style).filter(Boolean)]) {
      await wait(() => ensureRenderingFontsLoaded(renderStyle?.sinhalaRendering ?? "unicode", {
        englishFontFamily: renderStyle?.fontFamily,
        sinhalaFontFamily: renderStyle?.sinhalaFontFamily,
      }));
    }
    const makeCanvas = (w: number, h: number) => {
      checkExportAbort(signal);
      const canvas = document.createElement("canvas");
      canvases.push(canvas);
      canvas.width = w;
      canvas.height = h;
      const context = canvas.getContext("2d");
      if (!context) throw new ExportError("OUT_OF_MEMORY");
      return { canvas, context };
    };
    const { canvas: frameCanvas, context: frameContext } = makeCanvas(width, height);
    const { canvas: displayCanvas, context: displayContext } = makeCanvas(width, height);
    const { canvas: offscreenCanvas, context: ctx } = makeCanvas(codedDimensions.width, codedDimensions.height);
    const target = new BufferTarget();
    output = new Output({ format: new Mp4OutputFormat(), target });
    canvasSource = new CanvasSource(offscreenCanvas, { codec: "avc", bitrate });
    output.addVideoTrack(canvasSource, { rotation });
    let decoderConfig: Awaited<ReturnType<NonNullable<typeof audioTrack>["getDecoderConfig"]>> = null;
    if (audioTrack) {
      if (!audioTrack.codec) throw new ExportError("AUDIO_PRESERVATION_FAILED");
      try {
        convertAudio = await wait(() => shouldConvertToAac(audioTrack));
        audioSource = convertAudio
          ? new AudioSampleSource({ codec: "aac", bitrate: CONVERTED_AUDIO_BITRATE })
          : new EncodedAudioPacketSource(audioTrack.codec as AudioCodec);
        output.addAudioTrack(audioSource);
        if (!convertAudio) decoderConfig = await wait(() => audioTrack.getDecoderConfig());
      } catch (error) {
        const safe = safeExportError(error, signal);
        if (safe.code === "CANCELLED" || safe.code === "OUT_OF_MEMORY") throw safe;
        throw new ExportError("AUDIO_PRESERVATION_FAILED");
      }
    }
    await wait(() => output!.start());
    progress("Encoding", 0);
    let audioPacketsCopied = 0;
    let audioSamplesConverted = 0;
    if (audioTrack && audioSource) {
      try {
        if (audioSource instanceof EncodedAudioPacketSource) {
          const packetSource = audioSource;
          for await (const packet of new EncodedPacketSink(audioTrack).packets()) {
            checkExportAbort(signal);
            await wait(() => packetSource.add(packet, decoderConfig ? { decoderConfig } : undefined));
            audioPacketsCopied++;
          }
        } else {
          const sampleSource = audioSource;
          for await (const sample of new AudioSampleSink(audioTrack).samples()) {
            try {
              checkExportAbort(signal);
              await wait(() => sampleSource.add(sample));
              audioSamplesConverted++;
            } finally { sample.close(); }
          }
        }
        checkExportAbort(signal);
        audioClosed = true;
        audioSource.close();
      } catch (error) {
        const safe = safeExportError(error, signal);
        if (safe.code === "CANCELLED" || safe.code === "OUT_OF_MEMORY") throw safe;
        throw new ExportError("AUDIO_PRESERVATION_FAILED");
      }
    }
    assertSourceAudioPreserved({
      audioTrackFound: Boolean(audioTrack),
      audioPacketsCopied: convertAudio ? audioSamplesConverted : audioPacketsCopied,
    });
    const outputAudioCodec = audioTrack ? (convertAudio ? "aac" : audioTrack.codec) : null;
    const frames: FrameTiming[] = [];
    for await (const sample of new VideoSampleSink(videoTrack).samples()) {
      try {
        checkExportAbort(signal);
        const timestampSec = sample.timestamp;
        sample.drawWithFit(frameContext, { fit: "fill" });
        paintFrame(displayContext, frameCanvas, width, height, timestampSec, captions, style, width, height);
        copyDisplayCanvasForRotation(ctx, displayCanvas, rotation);
        await wait(() => canvasSource!.add(sample.timestamp, sample.duration));
        if (frames.length >= MAX_VERIFICATION_FRAMES) throw new ExportError("VERIFICATION_FAILED");
        frames.push({ timestamp: sample.timestamp, duration: sample.duration });
        frameCount++;
        const elapsed = Math.max(0.001, (performance.now() - t0) / 1000);
        progress("Encoding", durationSec > 0 ? Math.min(98, Math.round(timestampSec / durationSec * 98)) : 0,
          Number((timestampSec / elapsed).toFixed(1)), Number((frameCount / elapsed).toFixed(1)));
      } finally { sample.close(); }
    }
    checkExportAbort(signal);
    canvasClosed = true;
    canvasSource.close();
    progress("Finalizing", 98);
    await wait(async () => { await output!.finalize(); isFinalized = true; });
    const buffer = target.buffer;
    if (!buffer || buffer.byteLength === 0) throw new ExportError("EMPTY_OUTPUT");
    const blob = new Blob([buffer], { type: "video/mp4" });
    checkExportAbort(signal);
    progress("Verifying", 99);
    const verifyStarted = performance.now();
    verificationStarted = verifyStarted;
    const verified = await wait(() => verifyExport(blob, {
      width, height, codedWidth: codedDimensions.width, codedHeight: codedDimensions.height,
      rotation, durationSec, frames, audioCodec: outputAudioCodec,
      // Re-encoding changes the packet count; the verifier still requires audio packets.
      audioPacketsCopied: convertAudio ? null : audioPacketsCopied,
    }, signal));
    const verifyMs = Math.max(0, performance.now() - verifyStarted);
    progress("Done", 100);
    const elapsedSec = Number(((performance.now() - t0) / 1000).toFixed(2));
    return {
      ...verified, audioPacketsCopied, audioTrackFound: Boolean(audioTrack),
      audioCodec: outputAudioCodec, audioConverted: convertAudio, durationSec, frameCount, elapsedSec, verifyMs,
      speedMultiplier: elapsedSec > 0 ? Number((durationSec / elapsedSec).toFixed(1)) : 1,
      outputWidth: width, outputHeight: height, bitrate, rotation,
    };
  } catch (error) {
    const safe = safeExportError(error, signal);
    if (verificationStarted !== undefined) safe.verifyMs = Math.max(0, performance.now() - verificationStarted);
    throw safe;
  } finally {
    signal?.removeEventListener("abort", disposeInput);
    if (canvasSource && !canvasClosed) { canvasClosed = true; try { canvasSource.close(); } catch { /* best effort */ } }
    if (audioSource && !audioClosed) { audioClosed = true; try { audioSource.close(); } catch { /* best effort */ } }
    if (output && !isFinalized && output.state !== "canceled") {
      try { await output.cancel(); } catch { /* best effort; never mask the safe error */ }
    }
    disposeInput();
    for (const canvas of canvases) { canvas.width = 0; canvas.height = 0; }
  }
}

export function encodedDimensionsForRotation(
  displayWidth: number,
  displayHeight: number,
  rotation: Rotation,
): Readonly<{ width: number; height: number }> {
  return rotation === 90 || rotation === 270
    ? { width: displayHeight, height: displayWidth }
    : { width: displayWidth, height: displayHeight };
}

export function copyDisplayCanvasForRotation(
  context: CanvasRenderingContext2D,
  displayCanvas: HTMLCanvasElement,
  rotation: Rotation,
): void {
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, context.canvas.width, context.canvas.height);
  if (rotation === 90) {
    context.translate(0, context.canvas.height);
    context.rotate(-Math.PI / 2);
  } else if (rotation === 180) {
    context.translate(context.canvas.width, context.canvas.height);
    context.rotate(Math.PI);
  } else if (rotation === 270) {
    context.translate(context.canvas.width, 0);
    context.rotate(Math.PI / 2);
  }
  context.drawImage(displayCanvas, 0, 0);
  context.restore();
}
