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

export interface ExportProgress {
  percent: number;
  frame: number;
  totalFrames?: number;
}

export interface ExportOptions {
  videoFile: File;
  captions: RenderCaption[];
  style: RenderStyle;
  quality?: "high" | "medium" | number;
  onProgress?: (progress: ExportProgress) => void;
}

export async function exportCaptionedMp4({
  videoFile,
  captions,
  style,
  quality = "high",
  onProgress,
}: ExportOptions): Promise<Blob> {
  // Ensure font is loaded before rendering frames
  try {
    if (typeof document !== "undefined" && document.fonts) {
      await document.fonts.load('700 40px "Noto Sans Sinhala"');
    }
  } catch {
    // Continue if font load API is unavailable in environment
  }

  const input = new Input({
    source: new BlobSource(videoFile),
    formats: ALL_FORMATS,
  });

  const videoTrack = await input.getPrimaryVideoTrack();
  if (!videoTrack) {
    throw new Error("No primary video track found in the source file.");
  }

  const audioTrack = await input.getPrimaryAudioTrack();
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

  // Audio passthrough if available and compatible
  let audioSource: EncodedAudioPacketSource | null = null;
  let decoderConfig: unknown = null;
  if (audioTrack && audioTrack.codec) {
    try {
      audioSource = new EncodedAudioPacketSource(audioTrack.codec as AudioCodec);
      output.addAudioTrack(audioSource);
      decoderConfig = await audioTrack.getDecoderConfig();
    } catch {
      audioSource = null;
    }
  }

  await output.start();

  if (audioTrack && audioSource) {
    try {
      for await (const packet of new EncodedPacketSink(audioTrack).packets()) {
        await audioSource.add(
          packet,
          decoderConfig ? ({ decoderConfig } as Parameters<typeof audioSource.add>[1]) : undefined
        );
      }
      audioSource.close();
    } catch {
      // Audio passthrough non-fatal fallback
    }
  }

  const videoSink = new VideoSampleSink(videoTrack);
  let frameCount = 0;

  for await (const sample of videoSink.samples()) {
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
      const percent = Math.min(100, Math.round((timestampSec / durationSec) * 100));
      onProgress({ percent, frame: frameCount });
    }
  }

  canvasSource.close();
  await output.finalize();

  const buffer = target.buffer;
  if (!buffer) {
    throw new Error("Export failed: Output buffer was empty.");
  }
  return new Blob([buffer], { type: "video/mp4" });
}
