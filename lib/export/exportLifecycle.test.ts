import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import type { RenderStyle } from "../renderer/canvasRenderer";
import { ExportError } from "./exportErrors";

const h = vi.hoisted(() => ({
  fail: "", abort: "", controller: new AbortController(), operations: [] as string[],
  counts: {} as Record<string, number>, audio: true, video: true, decode: true, encode: true,
  empty: false, timestamps: [0, 0.08, 0.04], canvases: [] as Array<{ width: number; height: number }>,
}));
function count(name: string) { h.counts[name] = (h.counts[name] ?? 0) + 1; }
async function step<T>(name: string, result: T): Promise<T> {
  h.operations.push(name);
  if (h.abort === name) h.controller.abort();
  if (h.fail === name) throw new Error("private source filename or caption");
  return result;
}
vi.mock("mediabunny", () => {
  const video = {
    getDisplayWidth: () => step("width", 1080), getDisplayHeight: () => step("height", 1920),
    getRotation: () => step("rotation", 90), canDecode: () => step("decode", h.decode),
  };
  const audio = { codec: "aac", getDecoderConfig: () => step("audioConfig", null) };
  return {
    ALL_FORMATS: [], BlobSource: class {},
    Input: class {
      getPrimaryVideoTrack() { return step("video", h.video ? video : null); }
      getPrimaryAudioTrack() { return step("audio", h.audio ? audio : null); }
      computeDuration() { return step("duration", 1); }
      dispose() { count("dispose"); }
    },
    canEncodeVideo: (_codec: string, options: unknown) => { expect(options).toMatchObject({ width: 1920, height: 1080 }); return step("encodeSupport", h.encode); },
    BufferTarget: class { buffer = h.empty ? null : new ArrayBuffer(8); }, Mp4OutputFormat: class {},
    Output: class {
      state = "pending";
      addVideoTrack() { count("videoTrack"); }
      addAudioTrack() { count("audioTrack"); }
      start() { return step("start", undefined); }
      finalize() { return step("finalize", undefined); }
      async cancel() { this.state = "canceled"; count("cancel"); }
    },
    CanvasSource: class {
      add() { return step("encode", undefined); }
      close() { count("canvasClose"); }
    },
    EncodedAudioPacketSource: class {
      add() { return step("audioCopy", undefined); }
      close() { count("audioClose"); }
    },
    EncodedPacketSink: class {
      async *packets() { await step("audioNext", undefined); yield {}; }
    },
    VideoSampleSink: class {
      async *samples() {
        for (const timestamp of h.timestamps) {
          await step("videoNext", undefined);
          yield { timestamp, duration: 0.04, drawWithFit: () => { count("draw"); if (h.fail === "draw") throw new Error("private"); }, close: () => count("sampleClose") };
        }
      }
    },
  };
});
vi.mock("../fonts/fontLoader", () => ({ ensureFontsLoaded: () => step("fonts", []), ensureRenderingFontsLoaded: () => step("renderFonts", []) }));
vi.mock("../renderer/canvasRenderer", () => ({ paintFrame: () => count("paint") }));
vi.mock("./verifyExport", () => ({ MAX_VERIFICATION_FRAMES: 100_000, verifyExport: (blob: Blob) => h.fail === "verifyTimeout"
  ? Promise.reject(new ExportError("VERIFICATION_TIMEOUT")) : step("verify", { blob, verified: true }) }));

import { exportCaptionedMp4, type ExportProgress } from "./mediabunnyExporter";

const run = (onProgress?: (progress: ExportProgress) => void) => exportCaptionedMp4({
  videoFile: new File(["source"], "private.mp4"), captions: [], style: {} as RenderStyle,
  signal: h.controller.signal, onProgress,
});

beforeEach(() => {
  Object.assign(h, { fail: "", abort: "", controller: new AbortController(), operations: [], counts: {}, audio: true, video: true, decode: true, encode: true, empty: false, timestamps: [0, 0.08, 0.04], canvases: [] });
  vi.stubGlobal("document", { createElement: () => {
    const canvas = { width: 0, height: 0, getContext: () => ({ canvas, save() {}, restore() {}, setTransform() {}, clearRect() {}, translate() {}, rotate() {}, drawImage() {} }) };
    h.canvases.push(canvas); return canvas;
  } });
});
afterEach(() => vi.unstubAllGlobals());

describe("export lifecycle ownership", () => {
  it("preflights before fonts/canvases, uses monotonic progress and closes each resource once", async () => {
    const events: ExportProgress[] = [];
    const result = await run(p => events.push(p));
    expect(result.blob.size).toBe(8);
    expect(result.verified).toBe(true);
    expect(Number.isFinite(result.verifyMs)).toBe(true);
    expect(result.verifyMs).toBeGreaterThanOrEqual(0);
    expect(h.operations.indexOf("encodeSupport")).toBeLessThan(h.operations.indexOf("fonts"));
    expect(events.map(p => p.stage).filter((stage, i, all) => stage !== all[i - 1])).toEqual(["Preparing", "Encoding", "Finalizing", "Verifying", "Done"]);
    expect(events.map(p => p.percent)).toEqual([...events.map(p => p.percent)].sort((a, b) => a - b));
    expect(h.counts).toMatchObject({ dispose: 1, canvasClose: 1, audioClose: 1, sampleClose: 3, paint: 3 });
    expect(h.counts.cancel).toBeUndefined();
    expect(h.canvases.every(c => c.width === 0 && c.height === 0)).toBe(true);
  });
  it.each(["video", "audio", "duration", "width", "height", "rotation", "decode", "encodeSupport", "fonts", "renderFonts", "audioConfig", "start", "audioCopy", "audioNext", "videoNext", "encode", "draw", "finalize", "verify"])("cleans up after failure at %s", async point => {
    h.fail = point;
    await expect(run()).rejects.toMatchObject({ name: "ExportError" });
    expect(h.counts.dispose).toBe(1);
    expect(h.counts.canvasClose ?? 0).toBeLessThanOrEqual(1);
    expect(h.counts.audioClose ?? 0).toBeLessThanOrEqual(1);
    expect(h.counts.cancel ?? 0).toBeLessThanOrEqual(1);
    if (point === "encode" || point === "draw") expect(h.counts.sampleClose).toBe(1);
    if (["start", "audioCopy", "encode", "draw", "finalize"].includes(point)) expect(h.counts.cancel).toBe(1);
  });
  it.each(["video", "audio", "duration", "width", "height", "rotation", "decode", "encodeSupport", "fonts", "renderFonts", "audioConfig", "start", "audioCopy", "audioNext", "videoNext", "encode", "finalize", "verify"])("blocks success when cancelled at %s", async point => {
    h.abort = point;
    const events: string[] = [];
    await expect(run(p => events.push(p.stage))).rejects.toMatchObject({ code: "CANCELLED" });
    expect(events).not.toContain("Done");
    expect(h.counts.dispose).toBe(1);
    if (point === "videoNext" || point === "encode") expect(h.counts.sampleClose).toBe(1);
  });
  it.each([["decode", "UNSUPPORTED_DECODER"], ["encode", "UNSUPPORTED_ENCODER"], ["video", "MISSING_TRACK"]] as const)("rejects unavailable %s before heavy work", async (field, code) => {
    h[field] = false;
    await expect(run()).rejects.toMatchObject({ code });
    expect(h.canvases).toHaveLength(0);
    expect(h.operations).not.toContain("fonts");
  });
  it("preserves the silent-source path", async () => {
    h.audio = false;
    expect(await run()).toMatchObject({ audioTrackFound: false, audioPacketsCopied: 0 });
    expect(h.counts.audioTrack).toBeUndefined();
  });
  it("rejects empty output and allows a fresh run after failure", async () => {
    h.empty = true;
    await expect(run()).rejects.toMatchObject({ code: "EMPTY_OUTPUT" });
    h.empty = false;
    expect((await run()).blob.size).toBeGreaterThan(0);
  });
  it("measures only verification elapsed milliseconds in verifyMs", async () => {
    const clock = vi.spyOn(performance, "now").mockImplementation(() => h.operations.includes("verify") ? 42 : 0);
    try { expect((await run()).verifyMs).toBe(42); } finally { clock.mockRestore(); }
  });
  it("verification timeout never returns a result or emits Done and still disposes Input", async () => {
    h.fail = "verifyTimeout"; const stages: string[] = [];
    await expect(run(progress => stages.push(progress.stage))).rejects.toMatchObject({ code: "VERIFICATION_TIMEOUT" });
    expect(stages).toContain("Verifying"); expect(stages).not.toContain("Done");
    expect(h.counts.dispose).toBe(1); expect(h.counts.canvasClose).toBe(1);
  });
});
