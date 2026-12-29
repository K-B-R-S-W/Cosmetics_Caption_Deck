/**
 * Finds only the presenter in a video frame, leaving out people in pictures added to the video.
 * Runs on this device, like the person finder. A model that cuts out whatever is at one point is
 * asked for the presenter's body; what it misses (legs, a raised hand) is filled in from the person
 * finder where that joins on.
 */
import type { PersonCutout } from "../renderer/frameEffects";
import { loadPersonFinder, lookSize } from "./personSegmenter";

export type FramePoint = Readonly<{ x: number; y: number }>;
export type PresenterFinder = (source: CanvasImageSource, everyone: PersonCutout, point?: FramePoint) => PersonCutout | null;

/** The point model needs its own, older version of the library; see `scripts/copy-mediapipe.mjs`. */
export const TOUCH_WASM_PATH = "/mediapipe/touch";
export const TOUCH_MODEL_PATH = "/models/magic_touch.tflite";
/** Less of the frame than this was not the presenter's body. */
const MIN_COVERAGE = 0.03;
/** How much of a missed part's edge must join the presenter for it to be theirs. */
const MIN_CONTACT = 0.2;

const isOn = (alpha: ArrayLike<number>, index: number) => alpha[index] >= 128;

/** A point on the presenter's body: the one given, or the middle of the widest person low in the frame. */
export function presenterSeed(people: ArrayLike<number>, width: number, height: number, point?: FramePoint): FramePoint | null {
  if (point) {
    const px = Math.min(width - 1, Math.max(0, Math.round(point.x * width)));
    const py = Math.min(height - 1, Math.max(0, Math.round(point.y * height)));
    if (isOn(people, py * width + px)) return point;
    // They moved off the point: the nearest part of a person, if there is one close by.
    let best: FramePoint | null = null;
    let nearest = (Math.max(width, height) * 0.2) ** 2;
    for (let y = 0; y < height; y += 4) for (let x = 0; x < width; x += 4) {
      const distance = (x - px) ** 2 + (y - py) ** 2;
      if (distance < nearest && isOn(people, y * width + x)) { nearest = distance; best = { x: x / width, y: y / height }; }
    }
    if (best) return best;
  }
  for (const [from, to] of [[0.45, 0.6], [0.6, 0.95]] as const) {
    let widest = width * 0.06;
    let seed: FramePoint | null = null;
    for (let y = Math.floor(height * from); y < height * to; y += 2) {
      let start = -1;
      for (let x = 0; x <= width; x += 1) {
        const on = x < width && isOn(people, y * width + x);
        if (on && start < 0) start = x;
        if (!on && start >= 0) {
          if (x - start > widest) { widest = x - start; seed = { x: (start + x) / 2 / width, y: y / height }; }
          start = -1;
        }
      }
    }
    if (seed) return seed;
  }
  return null;
}

type Part = { pixels: number[]; top: number; joined: number; edge: number };

/** Connected areas of `inside`, with how much of each one's edge lies on `beside`. */
function partsOf(inside: Uint8Array, beside: Uint8Array | null, width: number, height: number): Part[] {
  const seen = new Uint8Array(inside.length);
  const parts: Part[] = [];
  for (let start = 0; start < inside.length; start += 1) {
    if (!inside[start] || seen[start]) continue;
    const part: Part = { pixels: [start], top: height, joined: 0, edge: 0 };
    seen[start] = 1;
    for (let i = 0; i < part.pixels.length; i += 1) {
      const at = part.pixels[i];
      const x = at % width;
      const y = (at - x) / width;
      if (y < part.top) part.top = y;
      const visit = (next: number) => {
        if (inside[next]) { if (!seen[next]) { seen[next] = 1; part.pixels.push(next); } return; }
        part.edge += 1;
        if (beside?.[next]) part.joined += 1;
      };
      if (x > 0) visit(at - 1);
      if (x < width - 1) visit(at + 1);
      if (y > 0) visit(at - width);
      if (y < height - 1) visit(at + width);
    }
    parts.push(part);
  }
  return parts;
}

/** The presenter's mask from the point model (0 to 1) and everyone's mask (0 to 255), both the same size. */
export function presenterMask(touch: ArrayLike<number>, people: ArrayLike<number>, width: number, height: number) {
  const size = width * height;
  const alpha = new Uint8ClampedArray(size * 4);
  const body = new Uint8Array(size);
  for (let i = 0; i < size; i += 1) body[i] = touch[i] > 0.5 ? 1 : 0;
  const found = partsOf(body, null, width, height).sort((a, b) => b.pixels.length - a.pixels.length);
  if (!found.length || found[0].pixels.length < size * MIN_COVERAGE) return null;
  const top = found[0].top;
  // Specks above the head are something in the added picture.
  const dropped = new Uint8Array(size);
  for (const part of found.slice(1)) if (part.top <= top) for (const i of part.pixels) { body[i] = 0; dropped[i] = 1; }
  const missed = new Uint8Array(size);
  for (let i = 0; i < size; i += 1) missed[i] = !body[i] && !dropped[i] && isOn(people, i) ? 1 : 0;
  const filled = new Uint8Array(size);
  for (const part of partsOf(missed, body, width, height)) {
    // Someone in an added picture reaches above the presenter's head, or hardly touches them.
    if (part.top > top && part.joined >= part.edge * MIN_CONTACT) for (const i of part.pixels) filled[i] = 1;
  }
  let total = 0;
  for (let i = 0; i < size; i += 1) {
    const v = Math.min(1, Math.max(0, (touch[i] - 0.3) / 0.4));
    let value = dropped[i] ? 0 : 255 * v * v * (3 - 2 * v);
    if (filled[i]) value = Math.max(value, people[i]);
    alpha[i * 4 + 3] = value;
    total += value / 255;
  }
  return { alpha, coverage: total / size, headTop: top / height };
}

let loading: Promise<PresenterFinder> | null = null;

async function create(): Promise<PresenterFinder> {
  // One after the other: the two library versions share a global while they load.
  await loadPersonFinder();
  const { FilesetResolver, InteractiveSegmenter } = await import("mediapipe-touch");
  const files = await FilesetResolver.forVisionTasks(TOUCH_WASM_PATH);
  const options = (delegate: "GPU" | "CPU") => ({
    baseOptions: { modelAssetPath: TOUCH_MODEL_PATH, delegate }, outputConfidenceMasks: true, outputCategoryMask: false,
  });
  const segmenter = await InteractiveSegmenter.createFromOptions(files, options("GPU"))
    .catch(() => InteractiveSegmenter.createFromOptions(files, options("CPU")));
  const frame = document.createElement("canvas");
  const people = document.createElement("canvas");
  const mask = document.createElement("canvas");
  let cached: { time: number; source: CanvasImageSource; point?: FramePoint; value: PersonCutout | null } | null = null;
  return (source, everyone, point) => {
    const video = typeof HTMLVideoElement !== "undefined" && source instanceof HTMLVideoElement ? source : null;
    if (video && cached && cached.source === source && cached.time === video.currentTime && cached.point?.x === point?.x && cached.point?.y === point?.y) return cached.value;
    const size = lookSize(source);
    if (!size) return null;
    const { width, height } = size;
    for (const canvas of [frame, people, mask]) if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    const peopleContext = people.getContext("2d", { willReadFrequently: true });
    const frameContext = frame.getContext("2d");
    if (!peopleContext || !frameContext) return null;
    peopleContext.clearRect(0, 0, width, height);
    peopleContext.drawImage(everyone.mask, 0, 0, width, height);
    const pixels = peopleContext.getImageData(0, 0, width, height).data;
    const alpha = new Uint8Array(width * height);
    for (let i = 0; i < alpha.length; i += 1) alpha[i] = pixels[i * 4 + 3];
    let value: PersonCutout | null = null;
    const seed = presenterSeed(alpha, width, height, point);
    if (seed) {
      frameContext.drawImage(source, 0, 0, width, height);
      segmenter.segment(frame, { keypoint: seed }, (result) => {
        const confidence = result.confidenceMasks?.at(-1);
        if (!confidence || confidence.width !== width || confidence.height !== height) return;
        const found = presenterMask(confidence.getAsFloat32Array(), alpha, width, height);
        if (!found) return;
        mask.getContext("2d")?.putImageData(new ImageData(found.alpha, width, height), 0, 0);
        value = { mask, coverage: found.coverage, headTop: found.headTop };
      });
    }
    if (video) cached = { time: video.currentTime, source, point, value };
    return value;
  };
}

export function loadPresenterFinder(): Promise<PresenterFinder> {
  loading ??= create().catch((error: unknown) => { loading = null; throw error; });
  return loading;
}
