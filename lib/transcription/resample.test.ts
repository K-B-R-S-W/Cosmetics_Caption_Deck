import { describe, expect, it } from "vitest";

import { resampleMono } from "./resample";

const OUT = 16_000;

function tone(hz: number, rate: number, seconds = 1): Float32Array {
  return new Float32Array(rate * seconds).map((_, i) =>
    Math.sin(2 * Math.PI * hz * i / rate + 0.7));
}

/** Amplitude of one frequency, measured away from the filter's edge effects. */
function amplitudeAt(samples: Float32Array, hz: number): number {
  const from = 800;
  const to = samples.length - 800;
  let re = 0;
  let im = 0;
  for (let i = from; i < to; i += 1) {
    re += samples[i] * Math.cos(2 * Math.PI * hz * i / OUT);
    im += samples[i] * Math.sin(2 * Math.PI * hz * i / OUT);
  }
  return 2 * Math.hypot(re, im) / (to - from);
}

describe.each([48_000, 44_100])("resampleMono from %i Hz", (rate) => {
  it.each([200, 1_000, 4_000, 6_000])("keeps a %i Hz tone", (hz) => {
    expect(amplitudeAt(resampleMono(tone(hz, rate), rate, OUT), hz)).toBeCloseTo(1, 1);
  });

  it.each([10_000, 12_000, 15_000, 19_000])(
    "removes a %i Hz tone instead of folding it into the speech band",
    (hz) => {
      const folded = Math.abs(hz - Math.round(hz / OUT) * OUT);
      expect(amplitudeAt(resampleMono(tone(hz, rate), rate, OUT), folded)).toBeLessThan(0.01);
    },
  );

  it("preserves duration", () => {
    expect(resampleMono(tone(440, rate, 2), rate, OUT)).toHaveLength(2 * OUT);
  });
});

describe("resampleMono", () => {
  it("returns the input untouched at the target rate", () => {
    const input = tone(440, OUT);
    expect(resampleMono(input, OUT, OUT)).toBe(input);
  });

  it("does not shift audio in time", () => {
    const input = new Float32Array(48_000);
    input[24_000] = 1;
    const output = resampleMono(input, 48_000, OUT);
    const peak = output.reduce((best, value, i) => value > output[best] ? i : best, 0);
    expect(peak).toBe(8_000);
  });

  it("upsamples low-rate sources", () => {
    expect(amplitudeAt(resampleMono(tone(1_000, 8_000), 8_000, OUT), 1_000)).toBeCloseTo(1, 1);
  });
});
