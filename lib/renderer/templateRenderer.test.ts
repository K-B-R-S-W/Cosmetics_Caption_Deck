import { describe, expect, it, vi } from "vitest";

import {
  BUILTIN_CAPTION_TEMPLATES,
  applyStyleConfiguration,
  createProjectDocument,
  fromTranscriptionResult,
  toRenderCaptions,
} from "@/lib/captions";
import { paintFrame } from "./canvasRenderer";

function context() {
  return {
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
  } as unknown as CanvasRenderingContext2D;
}

function render(
  templateIndex: number,
  text: string,
  time: number,
  dimensions: readonly [number, number],
) {
  let sequence = 0;
  const cues = fromTranscriptionResult([{ s: 0, e: 3, t: text }], () => `template-${++sequence}`);
  const document = applyStyleConfiguration(
    createProjectDocument({ cues }),
    BUILTIN_CAPTION_TEMPLATES[templateIndex],
  );
  const target = context();
  const captions = toRenderCaptions(document);
  const result = paintFrame(
    target,
    {} as CanvasImageSource,
    dimensions[0],
    dimensions[1],
    time,
    captions,
    { ...document.globalStyle, placement: document.position },
    dimensions[0],
    dimensions[1],
  );
  return { target, result };
}

describe("CaptionDeck template preview/export parity", () => {
  const samples = [
    "සිංහල අකුරු",
    "English caption words",
    "අද skincare routine එක",
  ];

  it.each(BUILTIN_CAPTION_TEMPLATES.map((template, index) => [template.name, index] as const))(
    "keeps %s identical at three ratios for Sinhala, English and mixed text at three times",
    (_name, index) => {
      for (const dimensions of [[1_080, 1_920], [1_080, 1_080], [1_920, 1_080]] as const) {
        for (const text of samples) {
          for (const time of [0.1, 1.2, 2.4]) {
            const preview = render(index, text, time, dimensions);
            const exported = render(index, text, time, dimensions);
          expect(vi.mocked(exported.target.fillText).mock.calls)
            .toEqual(vi.mocked(preview.target.fillText).mock.calls);
          expect(vi.mocked(exported.target.strokeText).mock.calls)
            .toEqual(vi.mocked(preview.target.strokeText).mock.calls);
          expect(vi.mocked(exported.target.roundRect).mock.calls)
            .toEqual(vi.mocked(preview.target.roundRect).mock.calls);
          expect(vi.mocked(exported.target.translate).mock.calls)
            .toEqual(vi.mocked(preview.target.translate).mock.calls);
          expect(vi.mocked(exported.target.scale).mock.calls)
            .toEqual(vi.mocked(preview.target.scale).mock.calls);
            expect(exported.result).toEqual(preview.result);
          }
        }
      }
    },
  );
});
