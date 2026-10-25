import { describe, expect, it } from "vitest";

import {
  assertSourceAudioPreserved,
  copyDisplayCanvasForRotation,
  encodedDimensionsForRotation,
} from "./mediabunnyExporter";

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

describe("MP4 rotation preservation", () => {
  it("uses coded dimensions that produce the requested display dimensions", () => {
    expect(encodedDimensionsForRotation(1080, 1920, 0)).toEqual({ width: 1080, height: 1920 });
    expect(encodedDimensionsForRotation(1080, 1920, 90)).toEqual({ width: 1920, height: 1080 });
    expect(encodedDimensionsForRotation(1080, 1920, 270)).toEqual({ width: 1920, height: 1080 });
  });

  it("inverse-rotates the painted display frame before retaining rotation metadata", () => {
    const calls: string[] = [];
    const context = {
      canvas: { width: 1920, height: 1080 },
      save: () => calls.push("save"),
      setTransform: () => calls.push("identity"),
      clearRect: () => calls.push("clear"),
      translate: (x: number, y: number) => calls.push(`translate:${x}:${y}`),
      rotate: (angle: number) => calls.push(`rotate:${angle}`),
      drawImage: () => calls.push("draw"),
      restore: () => calls.push("restore"),
    } as unknown as CanvasRenderingContext2D;
    copyDisplayCanvasForRotation(context, {} as HTMLCanvasElement, 90);
    expect(calls).toEqual([
      "save", "identity", "clear", "translate:0:1080", `rotate:${-Math.PI / 2}`, "draw", "restore",
    ]);
  });
});
