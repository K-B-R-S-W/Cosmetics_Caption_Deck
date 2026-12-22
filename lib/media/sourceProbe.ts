import {
  ALL_FORMATS,
  BlobSource,
  Input,
  Mp4OutputFormat,
  type Rotation,
} from "mediabunny";

import { MAX_EDITOR_VIDEO_SECONDS } from "@/lib/editor/editorShellState";

const SUPPORTED_INPUT_CONTAINERS = new Set(["video/mp4", "video/quicktime"]);

export type SourceProbeMetadata = Readonly<{
  container: string;
  videoCodec: string | null;
  audioCodec: string | null;
  width: number;
  height: number;
  rotation: Rotation;
  duration: number;
  videoDecodable: boolean;
  audioDecodable: boolean;
}>;

export type SourceProbeFailureCode =
  | "SOURCE_UNREADABLE"
  | "VIDEO_TRACK_MISSING"
  | "VIDEO_CODEC_UNSUPPORTED"
  | "VIDEO_DECODE_UNSUPPORTED"
  | "AUDIO_TRACK_MISSING"
  | "AUDIO_CODEC_UNSUPPORTED"
  | "AUDIO_DECODE_UNSUPPORTED"
  | "DURATION_UNSUPPORTED";

export type SourceProbeOutcome =
  | Readonly<{ ok: true; metadata: SourceProbeMetadata }>
  | Readonly<{
      ok: false;
      code: SourceProbeFailureCode;
      message: string;
    }>;

const CONVERT_INSTRUCTION =
  "Convert unsupported video to H.264/AAC MP4 before editing.";

export const HEVC_UNSUPPORTED_MESSAGE =
  "This video uses HEVC (the iPhone default), which this browser cannot play. Open CaptionDeck in Safari or in a recent Chrome or Edge on a computer with HEVC support, or save the video as H.264 (\"Most Compatible\" on iPhone) and choose it again.";

export const OLD_BROWSER_MESSAGE =
  "This browser is too old to edit video here. Update it, or use a recent Chrome, Edge or Safari (16.4 or later).";

/** Editing and export read video with WebCodecs, which older browsers do not have. */
function lacksWebCodecs(): boolean {
  return typeof window !== "undefined" && typeof (globalThis as { VideoDecoder?: unknown }).VideoDecoder === "undefined";
}

/** The editor also plays the video in a <video> element, so HEVC must be playable there, not just decodable. */
function canPlayHevcInElement(): boolean {
  if (typeof document === "undefined") return true;
  const video = document.createElement("video");
  return ["hvc1.1.6.L93.B0", "hev1.1.6.L93.B0"].some(
    (codec) => video.canPlayType(`video/mp4; codecs="${codec}"`) !== "",
  );
}

function failure(
  code: SourceProbeFailureCode,
  message: string,
): SourceProbeOutcome {
  return { ok: false, code, message };
}

export function assessSourceMetadata(
  metadata: SourceProbeMetadata,
  mp4AudioCodecs: readonly string[],
): SourceProbeOutcome {
  if (!SUPPORTED_INPUT_CONTAINERS.has(metadata.container)) {
    return failure(
      "SOURCE_UNREADABLE",
      `This video container is not supported. ${CONVERT_INSTRUCTION}`,
    );
  }
  if (!metadata.videoCodec) {
    return failure(
      "VIDEO_TRACK_MISSING",
      `No supported video track was found. ${CONVERT_INSTRUCTION}`,
    );
  }
  // iPhones record HEVC by default. It is fine when this browser can decode it (the export still comes out as H.264).
  if (metadata.videoCodec === "hevc" && !metadata.videoDecodable) {
    return failure("VIDEO_CODEC_UNSUPPORTED", HEVC_UNSUPPORTED_MESSAGE);
  }
  if (metadata.videoCodec !== "avc" && metadata.videoCodec !== "hevc") {
    return failure(
      "VIDEO_CODEC_UNSUPPORTED",
      `This video codec is not supported. ${CONVERT_INSTRUCTION}`,
    );
  }
  if (!metadata.videoDecodable) {
    return failure(
      "VIDEO_DECODE_UNSUPPORTED",
      // Without WebCodecs no video can be read, so converting the file would not help.
      lacksWebCodecs()
        ? OLD_BROWSER_MESSAGE
        : `This browser cannot decode the video track. ${CONVERT_INSTRUCTION}`,
    );
  }
  if (!metadata.audioCodec) {
    return failure(
      "AUDIO_TRACK_MISSING",
      "This video has no audio track. Add an AAC audio track or convert it to an H.264/AAC MP4 before editing.",
    );
  }
  if (!mp4AudioCodecs.includes(metadata.audioCodec)) {
    return failure(
      "AUDIO_CODEC_UNSUPPORTED",
      `This audio codec cannot be preserved in an MP4 export. ${CONVERT_INSTRUCTION}`,
    );
  }
  if (!metadata.audioDecodable) {
    return failure(
      "AUDIO_DECODE_UNSUPPORTED",
      `This browser cannot decode the audio track. ${CONVERT_INSTRUCTION}`,
    );
  }
  if (
    !Number.isFinite(metadata.duration) ||
    metadata.duration <= 0 ||
    metadata.duration > MAX_EDITOR_VIDEO_SECONDS
  ) {
    return failure(
      "DURATION_UNSUPPORTED",
      "Choose a video longer than zero seconds and no longer than four minutes.",
    );
  }
  return { ok: true, metadata };
}

async function inspectInput(input: Input): Promise<SourceProbeOutcome> {
  try {
    if (!(await input.canRead())) {
      return failure(
        "SOURCE_UNREADABLE",
        `This file is not a readable video. ${CONVERT_INSTRUCTION}`,
      );
    }

    const [format, videoTrack, audioTrack, duration] = await Promise.all([
      input.getFormat(),
      input.getPrimaryVideoTrack(),
      input.getPrimaryAudioTrack(),
      input.computeDuration(),
    ]);
    if (!videoTrack) {
      return failure(
        "VIDEO_TRACK_MISSING",
        `No supported video track was found. ${CONVERT_INSTRUCTION}`,
      );
    }

    const [
      videoCodec,
      videoDecodable,
      width,
      height,
      rotation,
      audioCodec,
      audioDecodable,
    ] = await Promise.all([
      videoTrack.getCodec(),
      videoTrack.canDecode(),
      videoTrack.getDisplayWidth(),
      videoTrack.getDisplayHeight(),
      videoTrack.getRotation(),
      audioTrack?.getCodec() ?? Promise.resolve(null),
      audioTrack?.canDecode() ?? Promise.resolve(false),
    ]);

    return assessSourceMetadata(
      {
        container: format.mimeType,
        videoCodec,
        audioCodec,
        width,
        height,
        rotation,
        duration,
        videoDecodable: videoCodec === "hevc" ? videoDecodable && canPlayHevcInElement() : videoDecodable,
        audioDecodable,
      },
      new Mp4OutputFormat().getSupportedAudioCodecs(),
    );
  } catch {
    return failure(
      "SOURCE_UNREADABLE",
      `This file could not be inspected safely. ${CONVERT_INSTRUCTION}`,
    );
  }
}

export async function probeSource(file: File, options: { signal?: AbortSignal; timeoutMs?: number } = {}): Promise<SourceProbeOutcome> {
  if (options.signal?.aborted) throw new DOMException("Source inspection cancelled", "AbortError");
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  try {
    return await Promise.race([inspectInput(input), new Promise<never>((_resolve, reject) => {
      abort = () => reject(new DOMException("Source inspection cancelled", "AbortError"));
      options.signal?.addEventListener("abort", abort, { once: true });
      timer = setTimeout(() => reject(new Error("Source inspection timed out. Choose the file again.")), options.timeoutMs ?? 15000);
    })]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (abort) options.signal?.removeEventListener("abort", abort);
    input.dispose();
  }
}
