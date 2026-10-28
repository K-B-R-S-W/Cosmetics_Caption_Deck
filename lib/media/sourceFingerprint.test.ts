import { compareSourceIdentity } from "./sourceIdentity";
import { describe, expect, it, vi } from "vitest";

import {
  createSourceFingerprint,
  FINGERPRINT_SAMPLE_BYTES,
  fingerprintSampleRanges,
} from "./sourceFingerprint";
import type { SourceProbeMetadata } from "./sourceProbe";

const metadata: SourceProbeMetadata = {
  container: "video/mp4",
  videoCodec: "avc",
  audioCodec: "aac",
  width: 1080,
  height: 1920,
  rotation: 90,
  duration: 73.4,
  videoDecodable: true,
  audioDecodable: true,
};

function fileOfSize(size: number): File {
  return new File([new Uint8Array(size)], "source.mp4", {
    type: "application/octet-stream",
    lastModified: 1_700_000_000_000,
  });
}

describe("source fingerprint v1", () => {
  it("hashes a small file's available bytes exactly once", async () => {
    const file = fileOfSize(128);
    const slice = vi.spyOn(file, "slice");

    const fingerprint = await createSourceFingerprint(file, metadata);

    expect(slice).toHaveBeenCalledTimes(1);
    expect(slice).toHaveBeenCalledWith(0, 128);
    expect(fingerprint).toMatchObject({
      version: "v1",
      size: 128,
      lastModified: 1_700_000_000_000,
      duration: 73.4,
      width: 1080,
      height: 1920,
      rotation: 90,
      videoCodec: "avc",
      audioCodec: "aac",
    });
    expect(fingerprint.sampleSha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it("reads only labeled first, middle, and last 1 MiB samples", async () => {
    const size = 5 * FINGERPRINT_SAMPLE_BYTES;
    const file = fileOfSize(size);
    const slice = vi.spyOn(file, "slice");

    await createSourceFingerprint(file, metadata);

    expect(slice.mock.calls).toEqual([
      [0, FINGERPRINT_SAMPLE_BYTES],
      [2 * FINGERPRINT_SAMPLE_BYTES, 3 * FINGERPRINT_SAMPLE_BYTES],
      [4 * FINGERPRINT_SAMPLE_BYTES, 5 * FINGERPRINT_SAMPLE_BYTES],
    ]);
    expect(slice.mock.calls.reduce(
      (total, [start, end]) => total + Number(end) - Number(start),
      0,
    )).toBe(3 * FINGERPRINT_SAMPLE_BYTES);
  });

  it("defines deterministic sample ranges without reading the full large file", () => {
    expect(fingerprintSampleRanges(5 * FINGERPRINT_SAMPLE_BYTES)).toEqual([
      { label: "first", start: 0, end: FINGERPRINT_SAMPLE_BYTES },
      {
        label: "middle",
        start: 2 * FINGERPRINT_SAMPLE_BYTES,
        end: 3 * FINGERPRINT_SAMPLE_BYTES,
      },
      {
        label: "last",
        start: 4 * FINGERPRINT_SAMPLE_BYTES,
        end: 5 * FINGERPRINT_SAMPLE_BYTES,
      },
    ]);
  });

  it("keeps all probed identity fields in the fingerprint", async () => {
    const result = await createSourceFingerprint(fileOfSize(1), metadata);
    expect(result).toEqual(expect.objectContaining({
      duration: metadata.duration,
      width: metadata.width,
      height: metadata.height,
      rotation: metadata.rotation,
      videoCodec: metadata.videoCodec,
      audioCodec: metadata.audioCodec,
    }));
  });
});

it("rounds stored duration to milliseconds and retains comparison tolerance",async()=>{
 const precise={...metadata,duration:73.412345678912345};
 const result=await createSourceFingerprint(fileOfSize(1),precise);
 expect(result.duration).toBe(73.412);
 expect(compareSourceIdentity({...result,duration:precise.duration},result)).toBe("exact");
});
