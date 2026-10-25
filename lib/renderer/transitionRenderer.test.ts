import { describe, expect, it, vi } from "vitest";

import type { CaptionTransitionEffect } from "@/lib/captions/transitions";
import {
  paintFrame,
  isCanvasFilterSupported,
  resetCanvasFilterSupportForTests,
  type RenderCaption,
  type RenderStyle,
} from "./canvasRenderer";

const style: RenderStyle = {
  lay: "over",
  fs: 0.06,
  fc: "white",
  sc: "black",
  sw: 0.1,
  bold: true,
  bar: 0.2,
  pill: false,
  fontSize: 0.06,
  lineHeight: 1.2,
  maxLineWidth: 0.3,
  background: {
    mode: "box",
    color: "black",
    opacity: 0.7,
    paddingEm: 0.2,
    radiusEm: 0.1,
  },
};

function context(filterSupported = true) {
  const target = {
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: Array.from(text).length * 10 })),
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
    rotate: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
  if (filterSupported) {
    let filter = "none";
    Object.defineProperty(target, "filter", {
      configurable: true,
      get: () => filter,
      set: vi.fn((value: string) => { filter = value; }),
    });
  }
  return target;
}

function caption(effect: CaptionTransitionEffect, text = "Hello සිංහල wrapped caption"): RenderCaption {
  return {
    cueId: "cue-transition-test",
    s: 1,
    e: 3,
    t: text,
    style,
    transition: { effect, entranceDurationMs: 600, speed: 1 },
    highlight: {
      enabled: true,
      activeWordTextColor: "orange",
      activeWordBox: {
        enabled: true,
        fillColor: "gold",
        textColor: "black",
        opacity: 0.8,
        paddingEm: 0.2,
        radiusEm: 0.1,
      },
    },
    words: [
      { text: "Hello", start: 1, end: 1.5 },
      { text: "සිංහල", start: 1.5, end: 2 },
      { text: "wrapped", start: 2, end: 2.5 },
      { text: "caption", start: 2.5, end: 3 },
    ],
  };
}

function render(
  effect: CaptionTransitionEffect,
  time: number,
  reducedMotion = false,
  filterSupported = true,
) {
  resetCanvasFilterSupportForTests();
  const target = context(filterSupported);
  const result = paintFrame(
    target,
    {} as CanvasImageSource,
    400,
    700,
    time,
    [caption(effect)],
    style,
    400,
    700,
    { reducedMotion },
  );
  return { target, result };
}

describe("shared caption transition rendering", () => {
  it("feature-detects canvas filter support once and caches the result", () => {
    resetCanvasFilterSupportForTests();
    const target = context(true);
    expect(isCanvasFilterSupported(target)).toBe(true);
    expect(isCanvasFilterSupported(target)).toBe(true);
    const setter = Object.getOwnPropertyDescriptor(target, "filter")?.set as ReturnType<typeof vi.fn>;
    expect(setter.mock.calls.map((call) => call[0])).toEqual(["blur(1px)", "none"]);
  });

  it.each([
    "none", "soft-rise", "fade", "pop", "slide-up", "slide-down",
    "glide-left", "glide-right", "soft-zoom", "zoom-in", "zoom-out",
    "spring-pop", "float-in", "bounce", "drop-and-settle", "flash", "swing",
    "blur-in", "glitch", "typewriter", "word-by-word", "compact-emphasis",
  ] as const)(
    "keeps preview and export draw operations identical for %s at three times",
    (effect) => {
      for (const time of [1, 1.3, 1.7]) {
        const preview = render(effect, time);
        const exported = render(effect, time);
        expect(vi.mocked(exported.target.translate).mock.calls)
          .toEqual(vi.mocked(preview.target.translate).mock.calls);
        expect(vi.mocked(exported.target.scale).mock.calls)
          .toEqual(vi.mocked(preview.target.scale).mock.calls);
        expect(vi.mocked(exported.target.rotate).mock.calls)
          .toEqual(vi.mocked(preview.target.rotate).mock.calls);
        expect(vi.mocked(exported.target.fillText).mock.calls)
          .toEqual(vi.mocked(preview.target.fillText).mock.calls);
        expect(vi.mocked(exported.target.roundRect).mock.calls)
          .toEqual(vi.mocked(preview.target.roundRect).mock.calls);
        expect(exported.result).toEqual(preview.result);
      }
    },
  );

  it("transforms caption graphics only after drawing the source video", () => {
    const { target } = render("pop", 1);
    expect(vi.mocked(target.drawImage).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(target.translate).mock.invocationCallOrder[0]);
    expect(target.scale).toHaveBeenCalledWith(0.84, 0.84);
  });

  it("rotates swing around the caption's top-center pivot", () => {
    const { target, result } = render("swing", 1);
    expect(target.rotate).toHaveBeenCalledWith(expect.any(Number));
    const rotationOrder = vi.mocked(target.rotate).mock.invocationCallOrder[0];
    const sourceOrder = vi.mocked(target.drawImage).mock.invocationCallOrder[0];
    const firstCaptionFill = vi.mocked(target.fillText).mock.invocationCallOrder[0];
    expect(sourceOrder).toBeLessThan(rotationOrder);
    expect(rotationOrder).toBeLessThan(firstCaptionFill);
    expect(result.captionPlacement).not.toBeNull();
    const pivot = vi.mocked(target.translate).mock.calls.find((call) =>
      call[0] === result.captionPlacement!.centerX &&
      call[1] === result.captionPlacement!.bounds.top);
    expect(pivot).toBeDefined();
  });

  it("applies blur only to the saved caption block while the entrance is active", () => {
    const { target } = render("blur-in", 1.2);
    const setter = Object.getOwnPropertyDescriptor(target, "filter")?.set;
    expect(setter).toHaveBeenCalledWith("blur(1px)");
    expect(setter).toHaveBeenCalledWith(expect.stringMatching(/^blur\([\d.]+px\)$/u));
    const transitionFilterOrder = vi.mocked(setter as ReturnType<typeof vi.fn>)
      .mock.invocationCallOrder.at(-1)!;
    expect(vi.mocked(target.drawImage).mock.invocationCallOrder[0])
      .toBeLessThan(transitionFilterOrder);
    expect(transitionFilterOrder)
      .toBeLessThan(vi.mocked(target.fill).mock.invocationCallOrder[0]);
  });

  it("does not set a transition filter after blur completion", () => {
    const { target } = render("blur-in", 1.7);
    const setter = Object.getOwnPropertyDescriptor(target, "filter")?.set as ReturnType<typeof vi.fn>;
    expect(setter).not.toHaveBeenCalled();
  });

  it("uses the same plain-fade draw path when canvas filters are unsupported", () => {
    const preview = render("blur-in", 1.2, false, false);
    const exported = render("blur-in", 1.2, false, false);
    expect("filter" in preview.target).toBe(false);
    expect(vi.mocked(exported.target.fillText).mock.calls)
      .toEqual(vi.mocked(preview.target.fillText).mock.calls);
    expect(vi.mocked(exported.target.translate).mock.calls)
      .toEqual(vi.mocked(preview.target.translate).mock.calls);
  });

  it("preserves wrapped Sinhala highlighting inside the transition transform", () => {
    const { target } = render("slide-up", 1.75);
    expect(target.fillText).toHaveBeenCalled();
    expect(target.roundRect).toHaveBeenCalled();
    expect(target.translate).toHaveBeenCalled();
  });

  it("multiplies transition opacity into the background and highlight layers", () => {
    const target = context();
    let alpha = 1;
    const stack: number[] = [];
    const writes: number[] = [];
    Object.defineProperty(target, "globalAlpha", {
      get: () => alpha,
      set: (value: number) => {
        alpha = value;
        writes.push(value);
      },
    });
    vi.mocked(target.save).mockImplementation(() => {
      stack.push(alpha);
    });
    vi.mocked(target.restore).mockImplementation(() => {
      alpha = stack.pop() ?? 1;
    });
    paintFrame(
      target,
      {} as CanvasImageSource,
      400,
      700,
      1.3,
      [caption("fade")],
      style,
      400,
      700,
    );
    const transitionOpacity = writes[0];
    expect(transitionOpacity).toBeGreaterThan(0);
    expect(transitionOpacity).toBeLessThan(1);
    expect(writes).toContain(transitionOpacity * 0.7);
    expect(writes).toContain(transitionOpacity * 0.8);
  });

  it("makes reduced motion affect preview only when explicitly requested", () => {
    const preview = render("pop", 1, true);
    const exported = render("pop", 1);
    expect(preview.target.scale).toHaveBeenCalledWith(1, 1);
    expect(exported.target.scale).toHaveBeenCalledWith(0.84, 0.84);
  });

  it("is scrub-deterministic for the same timestamp", () => {
    const first = render("soft-rise", 1.234);
    const second = render("soft-rise", 1.234);
    expect(vi.mocked(second.target.translate).mock.calls)
      .toEqual(vi.mocked(first.target.translate).mock.calls);
    expect(vi.mocked(second.target.scale).mock.calls)
      .toEqual(vi.mocked(first.target.scale).mock.calls);
  });
});
