import { describe, expect, it } from "vitest";

import { assertSourceAudioPreserved } from "./mediabunnyExporter";

describe("MP4 source-audio preservation", () => {
  it("allows a silent source with no audio track", () => {
    expect(() => assertSourceAudioPreserved({
      audioTrackFound: false,
      audioPacketsCopied: 0,
    })).not.toThrow();
  });

  it("allows export only when the source audio packets were copied", () => {
    expect(() => assertSourceAudioPreserved({
      audioTrackFound: true,
      audioPacketsCopied: 399,
    })).not.toThrow();
  });

  it("fails closed instead of producing a silent export", () => {
    expect(() => assertSourceAudioPreserved({
      audioTrackFound: true,
      audioPacketsCopied: 0,
    })).toThrow("Source audio could not be preserved");
  });

  it("fails closed when packet copying reports any warning", () => {
    expect(() => assertSourceAudioPreserved({
      audioTrackFound: true,
      audioPacketsCopied: 12,
      audioWarning: "private codec failure",
    })).toThrow("Source audio could not be preserved");
  });
});
