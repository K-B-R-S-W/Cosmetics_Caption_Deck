import { describe, expect, it } from "vitest";

import {
  assessSourceMetadata,
  type SourceProbeMetadata,
} from "./sourceProbe";

const MP4_AUDIO_CODECS = ["aac", "mp3"];

function metadata(
  overrides: Partial<SourceProbeMetadata> = {},
): SourceProbeMetadata {
  return {
    container: "video/mp4",
    videoCodec: "avc",
    audioCodec: "aac",
    width: 1080,
    height: 1920,
    rotation: 0,
    duration: 240,
    videoDecodable: true,
    audioDecodable: true,
    ...overrides,
  };
}

describe("source compatibility probe", () => {
  it("accepts a real MP4/H.264/AAC probe result when both tracks decode", () => {
    expect(assessSourceMetadata(metadata(), MP4_AUDIO_CODECS)).toEqual({
      ok: true,
      metadata: metadata(),
    });
  });

  it("uses probed container and codecs rather than file extension or MIME", () => {
    const result = assessSourceMetadata(
      metadata({ container: "video/webm" }),
      MP4_AUDIO_CODECS,
    );
    expect(result).toMatchObject({ ok: false, code: "SOURCE_UNREADABLE" });
  });

  it("rejects HEVC with explicit H.264/AAC conversion guidance", () => {
    const result = assessSourceMetadata(
      metadata({ container: "video/quicktime", videoCodec: "hevc" }),
      MP4_AUDIO_CODECS,
    );
    expect(result).toMatchObject({ ok: false, code: "VIDEO_CODEC_UNSUPPORTED" });
    if (!result.ok) {
      expect(result.message).toContain("HEVC");
      expect(result.message).toContain("H.264/AAC MP4");
    }
  });

  it("rejects a video track the browser cannot decode", () => {
    expect(
      assessSourceMetadata(metadata({ videoDecodable: false }), MP4_AUDIO_CODECS),
    ).toMatchObject({ ok: false, code: "VIDEO_DECODE_UNSUPPORTED" });
  });

  it("gives a dedicated error for a missing audio track", () => {
    const result = assessSourceMetadata(
      metadata({ audioCodec: null, audioDecodable: false }),
      MP4_AUDIO_CODECS,
    );
    expect(result).toMatchObject({ ok: false, code: "AUDIO_TRACK_MISSING" });
    if (!result.ok) expect(result.message).toContain("no audio track");
  });

  it("rejects audio that cannot be contained in MP4", () => {
    const result = assessSourceMetadata(
      metadata({ audioCodec: "opus" }),
      MP4_AUDIO_CODECS,
    );
    expect(result).toMatchObject({ ok: false, code: "AUDIO_CODEC_UNSUPPORTED" });
    if (!result.ok) expect(result.message).toContain("MP4 export");
  });

  it("rejects an audio track the browser cannot decode", () => {
    expect(
      assessSourceMetadata(metadata({ audioDecodable: false }), MP4_AUDIO_CODECS),
    ).toMatchObject({ ok: false, code: "AUDIO_DECODE_UNSUPPORTED" });
  });

  it("keeps the four-minute duration ceiling", () => {
    expect(
      assessSourceMetadata(metadata({ duration: 240.01 }), MP4_AUDIO_CODECS),
    ).toMatchObject({ ok: false, code: "DURATION_UNSUPPORTED" });
  });
});
