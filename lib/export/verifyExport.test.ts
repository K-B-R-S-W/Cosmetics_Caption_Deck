import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExpectedExport, FrameTiming } from "./verifyExport";

const h = vi.hoisted(() => ({
  readable: true, format: "mp4", videos: 1, audios: 1, videoCodec: "avc", audioCodec: "aac",
  codedWidth: 1080, codedHeight: 1920, width: 1080, height: 1920, rotation: 0, duration: 1,
  frames: [] as FrameTiming[], audioPackets: 1, fail: "", abort: "", hang: "", disposed: 0,
  controller: new AbortController(), sourceOptions: {} as Record<string, unknown>, blob: undefined as Blob | undefined,
}));
async function step<T>(name: string, value: T): Promise<T> {
  if (h.abort === name) h.controller.abort();
  if (h.fail === name) throw new Error("private caption, filename or URL");
  if (h.hang === name) return new Promise<T>(() => {});
  return value;
}
vi.mock("mediabunny", () => {
  const MP4 = {};
  const video = {
    kind: "video", getCodec: () => step("videoCodec", h.videoCodec),
    getCodedWidth: () => step("codedWidth", h.codedWidth), getCodedHeight: () => step("codedHeight", h.codedHeight),
    getDisplayWidth: () => step("width", h.width), getDisplayHeight: () => step("height", h.height),
    getRotation: () => step("rotation", h.rotation),
  };
  const audio = { kind: "audio", getCodec: () => step("audioCodec", h.audioCodec) };
  return {
    MP4,
    BlobSource: class { constructor(blob: Blob, options: Record<string, unknown>) { h.blob = blob; h.sourceOptions = options; } },
    Input: class {
      canRead() { return step("readable", h.readable); }
      getFormat() { return step("format", h.format === "mp4" ? MP4 : {}); }
      getVideoTracks() { return step("videos", Array.from({ length: h.videos }, () => video)); }
      getAudioTracks() { return step("audios", Array.from({ length: h.audios }, () => audio)); }
      computeDuration() { return step("duration", h.duration); }
      dispose() { h.disposed++; }
    },
    EncodedPacketSink: class {
      constructor(private track: { kind: string }) {}
      packet(index: number) {
        const frames = this.track.kind === "video" ? h.frames : Array.from({ length: h.audioPackets }, () => ({ timestamp: 0, duration: 1 }));
        const frame = frames[index];
        return step(this.track.kind + "Packet", frame ? { ...frame, sequenceNumber: index, byteLength: 1, data: new Uint8Array(1) } : null);
      }
      getFirstPacket() { return this.packet(0); }
      getNextPacket(previous: { sequenceNumber: number }) { return this.packet(previous.sequenceNumber + 1); }
    },
  };
});
import { MAX_VERIFICATION_FRAMES, verificationTimeoutMs, verifyExport } from "./verifyExport";

const frame = { timestamp: 0, duration: 0.04 };
const expected = (frames: readonly FrameTiming[] = [frame]): ExpectedExport => ({
  width: 1080, height: 1920, codedWidth: 1080, codedHeight: 1920, rotation: 0,
  durationSec: 1, frames, audioCodec: "aac", audioPacketsCopied: 1,
});
const run = (input = expected()) => verifyExport(new Blob(["mp4 bytes"]), input, h.controller.signal);
beforeEach(() => {
  Object.assign(h, { readable: true, format: "mp4", videos: 1, audios: 1, videoCodec: "avc", audioCodec: "aac",
    codedWidth: 1080, codedHeight: 1920, width: 1080, height: 1920, rotation: 0, duration: 1,
    frames: [frame], audioPackets: 1, fail: "", abort: "", hang: "", disposed: 0, controller: new AbortController(), sourceOptions: {}, blob: undefined });
});
afterEach(() => vi.useRealTimers());

describe("runtime MP4 readback", () => {
  it("returns only the same verified Blob and disposes its bounded-cache Input", async () => {
    const result = await run();
    expect(result.blob).toBe(h.blob);
    expect(result.verified).toBe(true);
    expect(Object.keys(result).sort()).toEqual(["blob", "verified"]);
    expect(h.sourceOptions).toMatchObject({ maxCacheSize: 2 * 1024 * 1024, useStreamReader: false });
    expect(h.disposed).toBe(1);
  });
  it.each([
    ["readable", false], ["format", "webm"], ["videos", 0], ["videos", 2], ["audios", 0], ["audios", 2],
    ["videoCodec", "hevc"], ["audioCodec", "opus"], ["codedWidth", 720], ["codedHeight", 1280],
    ["width", 720], ["height", 1280], ["rotation", 90], ["duration", 0.5], ["duration", 1.5], ["duration", NaN],
    ["audioPackets", 0], ["audioPackets", 2],
  ] as const)("fails closed for wrong %s (%s)", async (field, value) => {
    Object.assign(h, { [field]: value });
    await expect(run()).rejects.toMatchObject({ code: "VERIFICATION_FAILED" });
    expect(h.disposed).toBe(1);
  });
  it.each(["readable", "format", "videos", "audios", "videoCodec", "codedWidth", "codedHeight", "width", "height", "rotation", "duration", "videoPacket", "audioCodec", "audioPacket"])("cancels during %s without returning an artifact", async operation => {
    h.abort = operation;
    await expect(run()).rejects.toMatchObject({ code: "CANCELLED" });
    expect(h.disposed).toBe(1);
  });
  it("allows a silent source but refuses unexpected output audio", async () => {
    h.audios = 0;
    expect(await run({ ...expected(), audioCodec: null, audioPacketsCopied: 0 })).toHaveProperty("verified", true);
    h.audios = 1;
    await expect(run({ ...expected(), audioCodec: null, audioPacketsCopied: 0 })).rejects.toMatchObject({ code: "VERIFICATION_FAILED" });
  });
  it("preserves copied non-AAC source audio without tightening admission", async () => {
    h.audioCodec = "opus";
    expect(await run({ ...expected(), audioCodec: "opus" })).toHaveProperty("verified", true);
  });
  it("accepts 23.976 fps timestamps without rounding to a constant integer fps", async () => {
    h.frames = Array.from({ length: 24 }, (_, i) => ({ timestamp: i / 23.976, duration: 1 / 23.976 }));
    h.duration = 24 / 23.976;
    expect(await run({ ...expected(h.frames), durationSec: h.duration })).toHaveProperty("verified", true);
  });
  it("compares variable frame durations and presentation timestamps independent of decode order", async () => {
    const frames = [{ timestamp: 0, duration: 0.04 }, { timestamp: 0.04, duration: 0.08 }, { timestamp: 0.12, duration: 0.88 }];
    h.frames = [frames[2], frames[0], frames[1]];
    expect(await run(expected(frames))).toHaveProperty("verified", true);
    h.frames = [frames[0], { timestamp: 0.06, duration: 0.06 }, frames[2]];
    await expect(run(expected(frames))).rejects.toMatchObject({ code: "VERIFICATION_FAILED" });
  });
  it("uses the larger of 100 ms and one source frame for duration tolerance", async () => {
    h.duration = 1.09;
    expect(await run()).toHaveProperty("verified", true);
    h.duration = 1.11;
    await expect(run({ ...expected(), frames: [{ timestamp: 0, duration: 0.04 }] })).rejects.toMatchObject({ code: "VERIFICATION_FAILED" });
    h.frames = [{ timestamp: 0, duration: 0.2 }, { timestamp: 0.2, duration: 0.8 }];
    expect(await run(expected(h.frames))).toHaveProperty("verified", true);
  });
  it.each([[], [{ timestamp: NaN, duration: 1 }], [{ timestamp: 0, duration: 0 }], [frame, frame]].map(frames => ({ frames })))("rejects missing, nonfinite or changed frame records (%j)", async ({ frames }) => {
    h.frames = frames;
    await expect(run()).rejects.toMatchObject({ code: "VERIFICATION_FAILED" });
  });
  it("bounds source frame records before opening an Input", async () => {
    await expect(run(expected(Array(MAX_VERIFICATION_FRAMES + 1).fill(frame)))).rejects.toMatchObject({ code: "VERIFICATION_FAILED" });
    expect(h.disposed).toBe(0);
  });
  it("times out a stalled parser, disposes once and clears the timer", async () => {
    vi.useFakeTimers(); h.hang = "readable";
    const pending = expect(run()).rejects.toMatchObject({ code: "VERIFICATION_TIMEOUT" });
    await vi.advanceTimersByTimeAsync(15_000);
    await pending;
    expect(h.disposed).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it.each([[18, 15_000], [21, 15_500], [240, 125_000]])("computes the pure budget for %s seconds", (duration, milliseconds) => {
    expect(verificationTimeoutMs(duration)).toBe(milliseconds);
  });
  it.each([[18, 15_000], [240, 125_000]])("applies the scaled timeout to a stalled %s-second verification", async (duration, milliseconds) => {
    vi.useFakeTimers(); h.hang = "readable";
    let settled = false;
    const pending = run({ ...expected(), durationSec: duration }).finally(() => { settled = true; });
    const rejected = expect(pending).rejects.toMatchObject({ code: "VERIFICATION_TIMEOUT" });
    await vi.advanceTimersByTimeAsync(milliseconds - 1);
    expect(settled).toBe(false); expect(h.disposed).toBe(0);
    await vi.advanceTimersByTimeAsync(1); await rejected;
    expect(h.disposed).toBe(1); expect(vi.getTimerCount()).toBe(0);
  });
  it("keeps a real mismatch distinct from timeout and clears its unused budget", async () => {
    vi.useFakeTimers(); h.videoCodec = "hevc";
    await expect(run()).rejects.toMatchObject({ code: "VERIFICATION_FAILED" });
    expect(h.disposed).toBe(1); expect(vi.getTimerCount()).toBe(0);
  });
  it("cancellation wins if the verification timer expires in the same turn", async () => {
    vi.useFakeTimers(); h.hang = "readable";
    const pending = expect(run()).rejects.toMatchObject({ code: "CANCELLED" });
    vi.advanceTimersByTime(15_000); h.controller.abort(); await pending;
    expect(h.disposed).toBe(1); expect(vi.getTimerCount()).toBe(0);
  });
  it("cancelling before a scaled deadline prevents a later timeout", async () => {
    vi.useFakeTimers(); h.hang = "readable";
    const pending = expect(run({ ...expected(), durationSec: 240 })).rejects.toMatchObject({ code: "CANCELLED" });
    await vi.advanceTimersByTimeAsync(15_000); h.controller.abort(); await pending;
    await vi.advanceTimersByTimeAsync(125_000);
    expect(h.disposed).toBe(1); expect(vi.getTimerCount()).toBe(0);
  });
  it("cancels a stalled parser immediately without waiting for its promise", async () => {
    h.hang = "readable";
    const pending = expect(run()).rejects.toMatchObject({ code: "CANCELLED" });
    h.controller.abort(); await pending;
    expect(h.disposed).toBe(1);
  });
  it.each(["readable", "videoPacket", "audioPacket"])("sanitizes parser/truncated payload failure at %s", async operation => {
    h.fail = operation;
    await expect(run()).rejects.toMatchObject({ code: "VERIFICATION_FAILED", message: "Export verification failed. Try exporting again or use another browser or device." });
  });
});

it("reads the authorized local MP4 fixture with the real parser and rejects truncated media", async () => {
  vi.doUnmock("mediabunny");
  vi.resetModules();
  const { readFileSync } = await import("node:fs");
  const { Input, BufferSource, ALL_FORMATS, EncodedPacketSink } = await import("mediabunny");
  const { verifyExport: realVerify } = await import("./verifyExport");
  const bytes = readFileSync("tests/fixtures/sample.mp4");
  const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS });
  try {
    const video = (await input.getPrimaryVideoTrack())!;
    const audio = (await input.getPrimaryAudioTrack())!;
    const frames: FrameTiming[] = [];
    for await (const packet of new EncodedPacketSink(video).packets()) frames.push({ timestamp: packet.timestamp, duration: packet.duration });
    let audioPacketsCopied = 0;
    for await (const _packet of new EncodedPacketSink(audio).packets()) { void _packet; audioPacketsCopied++; }
    const expectation: ExpectedExport = {
      width: await video.getDisplayWidth(), height: await video.getDisplayHeight(),
      codedWidth: await video.getCodedWidth(), codedHeight: await video.getCodedHeight(), rotation: await video.getRotation(),
      durationSec: await input.computeDuration(), frames, audioCodec: await audio.getCodec(), audioPacketsCopied,
    };
    const blob = new Blob([new Uint8Array(bytes)]);
    const checked = await realVerify(blob, expectation);
    expect(checked.blob).toBe(blob);
    expect(checked.verified).toBe(true);
    expect(Object.keys(checked).sort()).toEqual(["blob", "verified"]);
    await expect(realVerify(new Blob([new Uint8Array(bytes.subarray(0, Math.floor(bytes.length / 2)))]), expectation)).rejects.toMatchObject({ code: "VERIFICATION_FAILED" });
    await expect(realVerify(new Blob([new Uint8Array(bytes.subarray(0, 16))]), expectation)).rejects.toMatchObject({ code: "VERIFICATION_FAILED" });
  } finally { input.dispose(); }
});
