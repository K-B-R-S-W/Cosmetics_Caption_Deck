import { probeSource } from "./sourceProbe";
import { describe, expect, it, vi } from "vitest";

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

  it("accepts HEVC (iPhone video) when this browser can decode it", () => {
    const result = assessSourceMetadata(
      metadata({ container: "video/quicktime", videoCodec: "hevc", videoDecodable: true }),
      MP4_AUDIO_CODECS,
    );
    expect(result.ok).toBe(true);
  });

  it("explains HEVC clearly when this browser cannot play it", () => {
    const result = assessSourceMetadata(
      metadata({ container: "video/quicktime", videoCodec: "hevc", videoDecodable: false }),
      MP4_AUDIO_CODECS,
    );
    expect(result).toMatchObject({ ok: false, code: "VIDEO_CODEC_UNSUPPORTED" });
    if (!result.ok) {
      expect(result.message).toContain("HEVC");
      expect(result.message).toContain("iPhone");
      expect(result.message).toContain("Safari");
      expect(result.message).toContain("H.264");
    }
  });

  it("still rejects other codecs with conversion guidance", () => {
    const result = assessSourceMetadata(metadata({ videoCodec: "vp9" }), MP4_AUDIO_CODECS);
    expect(result).toMatchObject({ ok: false, code: "VIDEO_CODEC_UNSUPPORTED" });
    if (!result.ok) expect(result.message).toContain("H.264/AAC MP4");
  });

  it("rejects a video track the browser cannot decode", () => {
    expect(
      assessSourceMetadata(metadata({ videoDecodable: false }), MP4_AUDIO_CODECS),
    ).toMatchObject({ ok: false, code: "VIDEO_DECODE_UNSUPPORTED" });
  });

  it("tells an old browser without WebCodecs to update, not to convert a good file", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("VideoDecoder", undefined);
    try {
      const result = assessSourceMetadata(metadata({ videoDecodable: false }), MP4_AUDIO_CODECS);
      expect(result).toMatchObject({ ok: false, code: "VIDEO_DECODE_UNSUPPORTED" });
      if (!result.ok) {
        expect(result.message).toContain("too old");
        expect(result.message).not.toContain("Convert");
      }
      vi.stubGlobal("VideoDecoder", class {});
      const modern = assessSourceMetadata(metadata({ videoDecodable: false }), MP4_AUDIO_CODECS);
      if (!modern.ok) expect(modern.message).toContain("Convert unsupported video");
    } finally {
      vi.unstubAllGlobals();
    }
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

const inputDisposed=vi.hoisted(()=>vi.fn());
vi.mock("mediabunny",async original=>({...(await original<typeof import("mediabunny")>()),Input:class{canRead(){return new Promise(()=>{});}dispose(){inputDisposed();}}}));
it("cancels before opening an already-aborted source",async()=>{
 const controller=new AbortController();controller.abort();
 await expect(probeSource(new File(["x"],"x.mp4"),{signal:controller.signal})).rejects.toMatchObject({name:"AbortError"});
});
it("times out a stalled inspection and disposes the input",async()=>{
 inputDisposed.mockClear();vi.useFakeTimers();
 try {const promise=probeSource(new File(["x"],"x.mp4"),{timeoutMs:10});const assertion=expect(promise).rejects.toThrow("timed out");await vi.advanceTimersByTimeAsync(10);await assertion;expect(inputDisposed).toHaveBeenCalledOnce();}finally{vi.useRealTimers();}
});
it("aborts in-flight inspection and disposes the input",async()=>{
 inputDisposed.mockClear();const controller=new AbortController();
 const promise=probeSource(new File(["x"],"x.mp4"),{signal:controller.signal});const assertion=expect(promise).rejects.toMatchObject({name:"AbortError"});controller.abort();await assertion;expect(inputDisposed).toHaveBeenCalledOnce();
});
