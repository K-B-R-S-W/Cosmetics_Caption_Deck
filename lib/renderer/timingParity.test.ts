import fs from "node:fs";
import path from "node:path";

import { ALL_FORMATS, BufferSource, Input } from "mediabunny";
import { describe, expect, it, vi } from "vitest";

import { paintFrame, prepareCaptionLayout, type RenderCaption, type RenderStyle } from "./canvasRenderer";
import {
  DEFAULT_GLOBAL_STYLE,
  createProjectDocument,
  fromTranscriptionResult,
  toRenderCaptions,
} from "@/lib/captions";

const captions: RenderCaption[] = [{ s: 0, e: 2.5, t: "Boundary caption" }];
const style: RenderStyle = {
  lay: "over",
  fs: 0.055,
  fc: "white",
  sc: "black",
  sw: 0.18,
  bold: true,
  bar: 0.22,
  pill: false,
  yPosition: 0.72,
};

function captionDrawCount(time: number): number {
  const fillText = vi.fn();
  const context = {
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    measureText: vi.fn(() => ({ width: 100 })),
    fillText,
    strokeText: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
  paintFrame(context, {} as CanvasImageSource, 1_080, 1_920, time, captions, style, 1_080, 1_920);
  return fillText.mock.calls.length;
}

describe("preview/export cue-boundary timing parity", () => {
  it("uses the same renderer clock and transitions within one output frame", async () => {
    const previewSource = fs.readFileSync(path.resolve("components/editor/VideoStage.tsx"), "utf8");
    const exportSource = fs.readFileSync(path.resolve("lib/export/mediabunnyExporter.ts"), "utf8");
    expect(previewSource).toMatch(/paintFrame\([\s\S]*?videoElement\.currentTime/);
    expect(exportSource).toMatch(/paintFrame\([\s\S]*?sample\.timestamp/);

    const fixture = fs.readFileSync(path.resolve("tests/fixtures/sample.mp4"));
    const input = new Input({ source: new BufferSource(fixture), formats: ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    expect(track).not.toBeNull();
    const { averagePacketRate } = await track!.computePacketStats(100);
    const frameSeconds = 1 / averagePacketRate;

    expect(captionDrawCount(2.5 - frameSeconds)).toBeGreaterThan(0);
    expect(captionDrawCount(2.5)).toBe(0);
    expect(frameSeconds * 1_000).toBeLessThan(42);
  });

  it("keeps mixed Sinhala and English size scales on the shared path", () => {
    const exportSource = fs.readFileSync(
      path.resolve("lib/export/mediabunnyExporter.ts"),
      "utf8",
    );
    expect(exportSource).toMatch(
      /paintFrame\(displayContext, frameCanvas, width, height, timestampSec, captions, style/,
    );

    const cues = fromTranscriptionResult([
      { s: 0, e: 2, t: "I am සතුටින් ඉන්නවා" },
    ]);
    const document = createProjectDocument({
      cues,
      globalStyle: {
        ...DEFAULT_GLOBAL_STYLE,
        sinhalaSizeScale: 1.2,
        latinSizeScale: 0.8,
      },
    });
    const [caption] = toRenderCaptions(document);
    expect(caption.style?.sinhalaSizeScale).toBe(1.2);
    expect(caption.style?.latinSizeScale).toBe(0.8);

    const context = {
      font: "",
      measureText: (text: string) => ({ width: Array.from(text).length * 10 }),
    } as unknown as CanvasRenderingContext2D;
    const layout = prepareCaptionLayout(context, caption.t, 1_000, caption.style!);
    const basePx = Math.round(1_000 * (caption.style!.fontSize ?? caption.style!.fs));
    const runs = layout.lines.flatMap((line) => line.runs);
    expect(runs.filter((run) => run.script === "sinhala")
      .every((run) => run.fontSizePx === Math.round(basePx * 1.2))).toBe(true);
    expect(runs.filter((run) => run.script === "latin")
      .every((run) => run.fontSizePx === Math.round(basePx * 0.8))).toBe(true);
  });
});
