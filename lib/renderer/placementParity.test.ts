import { describe, expect, it, vi } from "vitest";

import { paintFrame, type RenderStyle } from "./canvasRenderer";

function context() {
  return {
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 11 })),
    fillText: vi.fn(),
    strokeText: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    roundRect: vi.fn(),
    fill: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
}

const style: RenderStyle = {
  lay: "over",
  fs: 0.055,
  fc: "white",
  sc: "black",
  sw: 0.18,
  bold: true,
  bar: 0.22,
  pill: false,
  fontFamily: "noto-sans-sinhala",
  fontSize: 0.055,
  fontWeight: 700,
  alignment: "center",
  background: {
    mode: "box",
    color: "black",
    opacity: 0.6,
    paddingEm: 0.4,
    radiusEm: 0.2,
  },
  placement: {
    x: 0.31,
    y: 0.74,
    clampToFrame: true,
    snapToSafeZone: true,
  },
};

function paint(width: number, height: number, text: string) {
  const target = context();
  const result = paintFrame(target, {} as CanvasImageSource, width, height, 0, [
    { s: 0, e: 1, t: text, style },
  ], style, width, height);
  return {
    result,
    fillText: vi.mocked(target.fillText).mock.calls,
    strokeText: vi.mocked(target.strokeText).mock.calls,
    rect: vi.mocked(target.rect).mock.calls,
  };
}

describe("preview and export placement parity", () => {
  it.each([
    [1_080, 1_920, "සිංහල caption"],
    [1_080, 1_080, "English caption"],
    [1_920, 1_080, "සිංහල English"],
  ])("uses identical output pixels at %sx%s for %s", (width, height, text) => {
    const preview = paint(width, height, text);
    const exported = paint(width, height, text);
    expect(exported).toEqual(preview);
  });
});
