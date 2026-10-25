import {
  Input,
  ALL_FORMATS,
  BlobSource,
  VideoSampleSink,
  EncodedPacketSink,
  EncodedAudioPacketSource,
  Output,
  Mp4OutputFormat,
  BufferTarget,
  CanvasSource,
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

export interface ExportProgress {
  percent: number;
  frame: number;
  totalFrames?: number;
  speedMultiplier?: number;
  fps?: number;
}

export interface ExportResult {
  blob: Blob;
  audioPacketsCopied: number;
  audioTrackFound: boolean;
  audioWarning?: string;
  durationSec: number;
  frameCount: number;
  elapsedSec: number;
  speedMultiplier: number;
  outputWidth: number;
  outputHeight: number;
  bitrate: number;
  rotation: Rotation;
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
    throw new Error("Source audio could not be preserved in the MP4 export.");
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
  // Ensure bundled local fonts are fully loaded before rendering frames
  await ensureFontsLoaded();
  const renderStyles = [style, ...captions.map((caption) => caption.style).filter(Boolean)];
  await Promise.all(renderStyles.map((renderStyle) => ensureRenderingFontsLoaded(
    renderStyle?.sinhalaRendering ?? "unicode",
    {
      englishFontFamily: renderStyle?.fontFamily,
      sinhalaFontFamily: renderStyle?.sinhalaFontFamily,
    },
  )));

  const input = new Input({
    source: new BlobSource(videoFile),
    formats: ALL_FORMATS,
  });

  const videoTrack = await input.getPrimaryVideoTrack();
  if (!videoTrack) {
    throw new Error("No primary video track found in the source file.");
  }

  const audioTrack = await input.getPrimaryAudioTrack();
  const audioTrackFound = Boolean(audioTrack);
  let audioPacketsCopied = 0;
  let audioWarning: string | undefined = undefined;

  const durationSec = await input.computeDuration();
  const [sourceWidth, sourceHeight, rotation] = await Promise.all([
    videoTrack.getDisplayWidth(),
    videoTrack.getDisplayHeight(),
    videoTrack.getRotation(),
  ]);
  const dimensions = computeExportDimensions(sourceWidth, sourceHeight, resolution);
  const width = dimensions.width;
  const height = dimensions.height;

  const frameCanvas = document.createElement("canvas");
  frameCanvas.width = width;
  frameCanvas.height = height;
  const frameContext = frameCanvas.getContext("2d");
  if (!frameContext) throw new Error("Failed to create source-frame 2D canvas context.");

  const displayCanvas = document.createElement("canvas");
  displayCanvas.width = width;
  displayCanvas.height = height;
  const displayContext = displayCanvas.getContext("2d");
  if (!displayContext) throw new Error("Failed to create display 2D canvas context.");

  const offscreenCanvas = document.createElement("canvas");
  const codedDimensions = encodedDimensionsForRotation(width, height, rotation);
  offscreenCanvas.width = codedDimensions.width;
  offscreenCanvas.height = codedDimensions.height;
  const ctx = offscreenCanvas.getContext("2d");
  if (!ctx) {
    throw new Error("Failed to create offscreen 2D canvas context.");
  }

  const bitrate = bitrateForExport(width, height, quality);

  const target = new BufferTarget();
  const output = new Output({
    format: new Mp4OutputFormat(),
    target,
  });

  const canvasSource = new CanvasSource(offscreenCanvas, {
    codec: "avc",
    bitrate,
  });

  output.addVideoTrack(canvasSource, { rotation });

  // Audio passthrough setup
  let audioSource: EncodedAudioPacketSource | null = null;
  let decoderConfig: unknown = null;
  if (audioTrack) {
    if (!audioTrack.codec) {
      audioWarning = "Audio track has no detected codec";
    } else {
      try {
        audioSource = new EncodedAudioPacketSource(audioTrack.codec as AudioCodec);
        output.addAudioTrack(audioSource);
        decoderConfig = await audioTrack.getDecoderConfig();
      } catch (err: unknown) {
        audioSource = null;
        audioWarning = `Unsupported audio codec '${audioTrack.codec}' for MP4 passthrough: ${
          err instanceof Error ? err.message : String(err)
        }`;
      }
    }
  }

  await output.start();
  let isFinalized = false;
  const t0 = performance.now();
  let frameCount = 0;

  try {
    // Copy audio packets and track count
    if (audioTrack && audioSource) {
      try {
        for await (const packet of new EncodedPacketSink(audioTrack).packets()) {
          if (signal?.aborted) throw new Error("Export canceled by user");
          await audioSource.add(
            packet,
            decoderConfig ? ({ decoderConfig } as Parameters<typeof audioSource.add>[1]) : undefined
          );
          audioPacketsCopied++;
        }
        audioSource.close();
      } catch (err: unknown) {
        if (signal?.aborted) throw err;
        audioWarning = `Audio packet copy failed: ${
          err instanceof Error ? err.message : String(err)
        }`;
      }
    }

    if (audioTrackFound && audioPacketsCopied === 0 && !audioWarning) {
      audioWarning = "No audio packets could be copied from the source video track";
    }
    assertSourceAudioPreserved({
      audioTrackFound,
      audioPacketsCopied,
      audioWarning,
    });

    const videoSink = new VideoSampleSink(videoTrack);

    for await (const sample of videoSink.samples()) {
      if (signal?.aborted) {
        sample.close();
        throw new Error("Export canceled by user");
      }

      const timestampSec = sample.timestamp;

      sample.drawWithFit(frameContext, { fit: "fill" });
      paintFrame(
        displayContext,
        frameCanvas,
        width,
        height,
        timestampSec,
        captions,
        style,
        width,
        height,
      );
      copyDisplayCanvasForRotation(ctx, displayCanvas, rotation);

      await canvasSource.add(sample.timestamp, sample.duration);
      sample.close();

      frameCount++;
      if (onProgress && durationSec > 0) {
        const now = performance.now();
        const elapsedSec = Math.max(0.001, (now - t0) / 1000);
        const speedMultiplier = Number((timestampSec / elapsedSec).toFixed(1));
        const fps = Number((frameCount / elapsedSec).toFixed(1));
        const percent = Math.min(100, Math.round((timestampSec / durationSec) * 100));
        onProgress({ percent, frame: frameCount, speedMultiplier, fps });
      }
    }

    canvasSource.close();
    await output.finalize();
    isFinalized = true;
  } finally {
    try {
      canvasSource.close();
    } catch {
      // Ignored if already closed
    }
    if (!isFinalized && output.state !== "canceled") {
      try {
        await output.cancel();
      } catch {
        // Output cancel best-effort cleanup
      }
    }
  }

  const buffer = target.buffer;
  if (!buffer) {
    throw new Error("Export failed: Output buffer was empty.");
  }

  const elapsedSec = Number(((performance.now() - t0) / 1000).toFixed(2));
  const speedMultiplier = elapsedSec > 0 ? Number((durationSec / elapsedSec).toFixed(1)) : 1;

  return {
    blob: new Blob([buffer], { type: "video/mp4" }),
    audioPacketsCopied,
    audioTrackFound,
    audioWarning,
    durationSec,
    frameCount,
    elapsedSec,
    speedMultiplier,
    outputWidth: width,
    outputHeight: height,
    bitrate,
    rotation,
  };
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
