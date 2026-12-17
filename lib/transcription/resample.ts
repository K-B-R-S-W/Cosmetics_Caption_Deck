/** Zero crossings of the sinc kept on each side. Higher is a steeper filter. */
const KERNEL_ZEROS = 24;
/** Leaves room below Nyquist for the filter to roll off. */
const CUTOFF_FRACTION = 0.92;

function greatestCommonDivisor(a: number, b: number): number {
  return b === 0 ? a : greatestCommonDivisor(b, a % b);
}

function buildKernel(
  fraction: number,
  halfWidth: number,
  cutoff: number,
): Float32Array {
  const kernel = new Float32Array(2 * halfWidth);
  let sum = 0;
  for (let tap = 0; tap < kernel.length; tap += 1) {
    const x = tap - halfWidth + 1 - fraction;
    const angle = Math.PI * cutoff * x;
    const sinc = x === 0 ? 1 : Math.sin(angle) / angle;
    const phase = Math.PI * x / halfWidth;
    const blackman = 0.42 + 0.5 * Math.cos(phase) + 0.08 * Math.cos(2 * phase);
    kernel[tap] = sinc * blackman;
    sum += kernel[tap];
  }
  for (let tap = 0; tap < kernel.length; tap += 1) kernel[tap] /= sum;
  return kernel;
}

/**
 * Band-limited (windowed-sinc) sample rate conversion. Content above the
 * target Nyquist frequency is filtered out first; plain interpolation would
 * alias it down into the speech band.
 */
export function resampleMono(
  samples: Float32Array,
  sourceRate: number,
  targetRate: number,
): Float32Array {
  if (sourceRate === targetRate) return samples;
  const output = new Float32Array(
    Math.max(1, Math.round(samples.length * targetRate / sourceRate)),
  );
  const divisor = greatestCommonDivisor(sourceRate, targetRate);
  const step = sourceRate / divisor;
  const phases = targetRate / divisor;
  const cutoff = Math.min(1, targetRate / sourceRate) * CUTOFF_FRACTION;
  const halfWidth = Math.ceil(KERNEL_ZEROS / cutoff);
  // The fractional source position repeats every `phases` output samples.
  const kernels = new Map<number, Float32Array>();

  for (let index = 0; index < output.length; index += 1) {
    const numerator = index * step;
    const phase = numerator % phases;
    let kernel = kernels.get(phase);
    if (!kernel) {
      kernel = buildKernel(phase / phases, halfWidth, cutoff);
      kernels.set(phase, kernel);
    }
    const first = Math.floor(numerator / phases) - halfWidth + 1;
    const from = Math.max(0, -first);
    const to = Math.min(kernel.length, samples.length - first);
    let value = 0;
    for (let tap = from; tap < to; tap += 1) {
      value += samples[first + tap] * kernel[tap];
    }
    output[index] = value;
  }
  return output;
}
