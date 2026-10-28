import { describe, expect, it } from "vitest";
import { compareSourceIdentity as compare, decodeSourceIdentity as decode, decodeSavedSourceIdentity, sourceDurationTolerance } from "./sourceIdentity";

const identity = { version: "v1", size: 100, lastModified: 1, duration: 100, width: 1920, height: 1080, rotation: 0, videoCodec: "avc", audioCodec: "aac", sampleSha256: "a".repeat(64) };
describe("source identity shape and sampled comparison", () => {
  it("accepts exact v1 and null and survives JSON roundtrip", () => {
    expect(decode(JSON.parse(JSON.stringify(identity)))).toEqual(identity);
    expect(decode(null)).toBeNull();
  });
  it.each([
    [], "url", { ...identity, extra: 1 }, { ...identity, version: "v2" },
    { ...identity, size: Infinity }, { ...identity, size: -1 },
    { ...identity, lastModified: Number.MAX_SAFE_INTEGER + 1 },
    { ...identity, duration: NaN }, { ...identity, duration: 0 },
    { ...identity, width: 1.2 }, { ...identity, height: 100001 },
    { ...identity, rotation: 360 }, { ...identity, rotation: "0" },
    { ...identity, sampleSha256: "A".repeat(64) }, { ...identity, sampleSha256: "a".repeat(65) },
    { ...identity, audioCodec: "x".repeat(4097) }, { ...identity, videoCodec: "path/avc" },
    { ...identity, sampleSha256: undefined },
  ])("rejects malformed or oversized identity %#", value => expect(() => decode(value)).toThrow());
  it.each([null, undefined, {}, { version: "v2", arbitrary: "future" }])("keeps saved legacy/future identity unknown %#", value => {
    expect(decodeSavedSourceIdentity(value)).toBeNull();
    expect(compare(value,identity)).toBe("unknown");
  });
  it.each([
    [identity, identity, true, "exact"],
    [identity, { ...identity, lastModified: 999 }, true, "exact"],
    [identity, { ...identity, sampleSha256: "b".repeat(64) }, true, "mismatch"],
    [identity, { ...identity, size: 101 }, true, "mismatch"],
    [identity, { ...identity, width: 1080, height: 1920, rotation: 90 }, true, "mismatch"],
    [identity, { ...identity, videoCodec: "hevc" }, true, "mismatch"],
    [identity, { ...identity, audioCodec: "opus" }, true, "mismatch"],
    [identity, identity, false, "unusable"],
    [null, null, true, "unusable"],
  ] as const)("comparison precedence %#", (saved,picked,usable,expected) => expect(compare(saved,picked,{}, {},usable)).toBe(expected));
  it.each([10,100,1000])("duration tolerance boundaries for %s seconds", duration => {
    const saved = { ...identity,duration }, tolerance = sourceDurationTolerance(duration);
    expect(compare(saved,{ ...saved,duration: duration+tolerance })).toBe("exact");
    expect(compare(saved,{ ...saved,duration: duration-tolerance })).toBe("exact");
    expect(compare(saved,{ ...saved,duration: duration+tolerance+0.00001 })).toBe("mismatch");
  });
  it("uses descriptive evidence only without a supported saved fingerprint", () => {
    const summary = {duration:100,width:1920,height:1080,container:"video/mp4",fileName:"old.mp4"};
    expect(compare(null,identity,summary,{container:"video/mp4",fileName:"renamed.mp4"})).toBe("probable");
    expect(compare(null,identity,{fileName:"same.mp4"},{fileName:"same.mp4"})).toBe("unknown");
    expect(compare(null,identity,summary,{container:"video/quicktime"})).toBe("unknown");
    expect(compare({...identity,sampleSha256:"b".repeat(64)},identity,summary,summary)).toBe("mismatch");
    expect(compare({version:"v99"},identity,summary,summary)).toBe("probable");
  });
});
