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
  QUALITY_HIGH,
  QUALITY_MEDIUM,
  type AudioCodec,
} from "mediabunny";
import { paintFrame, RenderCaption, RenderStyle } from "../renderer/canvasRenderer";
import { ensureFontsLoaded, ensureRenderingFontsLoaded } from "../fonts/fontLoader";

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
  quality?: "high" | "medium" | number;
  signal?: AbortSignal;
  onProgress?: (progress: ExportProgress) => void;
}

export async function exportCaptionedMp4({
  videoFile,
  captions,
  style,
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
  const width = videoTrack.displayWidth;
  const height = videoTrack.displayHeight;

  const offscreenCanvas = document.createElement("canvas");
  offscreenCanvas.width = width;
  offscreenCanvas.height = height;
  const ctx = offscreenCanvas.getContext("2d");
  if (!ctx) {
    throw new Error("Failed to create offscreen 2D canvas context.");
  }

  const bitrate =
    quality === "high"
      ? QUALITY_HIGH
      : quality === "medium"
      ? QUALITY_MEDIUM
      : typeof quality === "number"
      ? quality
      : QUALITY_HIGH;

  const target = new BufferTarget();
  const output = new Output({
    format: new Mp4OutputFormat(),
    target,
  });

  const canvasSource = new CanvasSource(offscreenCanvas, {
    codec: "avc",
    bitrate,
  });

  output.addVideoTrack(canvasSource);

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

      paintFrame(
        ctx,
        sample.toCanvasImageSource(),
        width,
        height,
        timestampSec,
        captions,
        style,
        width,
        height
      );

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
  };
}
