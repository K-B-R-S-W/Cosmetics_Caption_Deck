/**
 * Finds only the presenter in a video frame, leaving out people in pictures added to the video.
 * Runs on this device, like the person finder. A model that cuts out whatever is at one point is
 * asked for the presenter's body; what it misses (legs, a raised hand) is filled in from the person
 * finder where that joins on.
 */
import type { PersonCutout } from "../renderer/frameEffects";
import type { Cover } from "../captions/depth";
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

/** The connected area around a point, or null when the point is not on it. */
function areaAt(mask: ArrayLike<number>, width: number, height: number, point: FramePoint): number[] | null {
  const start = Math.min(height - 1, Math.floor(point.y * height)) * width + Math.min(width - 1, Math.floor(point.x * width));
  if (!(mask[start] > 0.5)) return null;
  const seen = new Uint8Array(width * height);
  const area = [start];
  seen[start] = 1;
  const visit = (next: number) => { if (!seen[next] && mask[next] > 0.5) { seen[next] = 1; area.push(next); } };
  for (let i = 0; i < area.length; i += 1) {
    const at = area[i];
    const x = at % width;
    if (x > 0) visit(at - 1);
    if (x < width - 1) visit(at + 1);
    if (at >= width) visit(at - width);
    if (at + width < mask.length) visit(at + width);
  }
  return area;
}

/** At least this much of what was cut out being a person means the picture is still there. */
const MIN_PERSON_SHARE = 0.4;

/** What a cut-out looks like: its share of the frame and its average colour. */
function lookOf(area: readonly number[], pixels: ArrayLike<number>, total: number): Required<Pick<Cover, "size" | "color">> {
  const sum = [0, 0, 0];
  for (const i of area) for (let c = 0; c < 3; c += 1) sum[c] += pixels[i * 4 + c];
  return { size: Math.round((area.length / total) * 1000) / 1000, color: [Math.round(sum[0] / area.length), Math.round(sum[1] / area.length), Math.round(sum[2] / area.length)] };
}

export const sameLook = (a: Cover, b: Cover) => Boolean(a.size && b.size && a.color && b.color
  && a.size < b.size * 1.8 && b.size < a.size * 1.8 && Math.hypot(...a.color.map((part, i) => part - b.color![i])) < 60);

/** What was cut out at a point, as a mask. Null when it is neither a person nor what was there before: the picture has gone. */
export function coverMask(touch: ArrayLike<number>, people: ArrayLike<number>, pixels: ArrayLike<number>, width: number, height: number, cover: Cover) {
  const area = areaAt(touch, width, height, cover);
  if (!area) return null;
  const total = width * height;
  const person = () => !cover.hand && area.reduce((sum, i) => sum + (isOn(people, i) ? 1 : 0), 0) >= area.length * MIN_PERSON_SHARE;
  const known = cover.size !== undefined;
  if (known ? !sameLook(cover, { ...cover, ...lookOf(area, pixels, total) }) && !person() : !cover.hand && !person()) return null;
  const alpha = new Uint8ClampedArray(total * 4);
  for (const i of area) alpha[i * 4 + 3] = 255 * Math.min(1, (touch[i] - 0.5) / 0.2 + 0.5);
  return { alpha, coverage: area.length / total, headTop: 0 };
}

/** Grows (or, with `on` 0, shrinks) an area by `reach` pixels each way. */
function spread(mask: Uint8Array, width: number, height: number, reach: number, on: 0 | 1): Uint8Array {
  let from = mask;
  for (const [step, length, lines, next] of [[1, width, height, width], [width, height, width, 1]] as const) {
    const to = new Uint8Array(from.length);
    for (let line = 0; line < lines; line += 1) {
      let last = -Infinity;
      const at = (i: number) => line * next + i * step;
      let ahead = 0;
      for (let i = 0; i < length; i += 1) {
        for (; ahead < length && ahead <= i + reach; ahead += 1) if (from[at(ahead)] === on) last = ahead;
        // `last` is the furthest one within reach ahead, or the nearest one behind.
        to[at(i)] = last >= i - reach ? on : on ? 0 : 1;
      }
    }
    from = to;
  }
  return from;
}

/** Closes thin gaps and small holes in and around what was cut out, where slivers of a caption would show. */
export function sealGaps(alpha: Uint8ClampedArray, people: ArrayLike<number>, width: number, height: number): void {
  const cut = new Uint8Array(width * height);
  const all = new Uint8Array(width * height);
  for (let i = 0; i < all.length; i += 1) { cut[i] = alpha[i * 4 + 3] >= 128 ? 1 : 0; all[i] = cut[i] || isOn(people, i) ? 1 : 0; }
  const reach = Math.round(width * 0.025);
  const closed = spread(spread(all, width, height, reach, 1), width, height, reach, 0);
  const seal = (part: Part) => { if (part.joined > 0) for (const i of part.pixels) { alpha[i * 4 + 3] = 255; cut[i] = 1; all[i] = 1; } };
  const thin = closed.map((on, i) => on && !all[i] ? 1 : 0);
  partsOf(thin, cut, width, height).forEach(seal);
  partsOf(all.map((on) => on ? 0 : 1), cut, width, height).filter((part) => part.pixels.length < all.length * 0.01).forEach(seal);
}

export type OtherPerson = Readonly<{ pixels: readonly number[]; box: Readonly<{ left: number; right: number; top: number; bottom: number }>; tries: readonly FramePoint[] }>;

/** The people who are not the presenter: their pixels, the box around them, and points on and just beside them to try. */
export function otherPerson(people: ArrayLike<number>, presenter: ArrayLike<number>, width: number, height: number): OtherPerson | null {
  const rest = new Uint8Array(width * height);
  for (let i = 0; i < rest.length; i += 1) rest[i] = isOn(people, i) && !isOn(presenter, i) ? 1 : 0;
  const parts = partsOf(rest, null, width, height).sort((a, b) => b.pixels.length - a.pixels.length);
  if (!parts.length || parts[0].pixels.length < rest.length * 0.015) return null;
  // A close-up of a face is often found in pieces; specks elsewhere are not part of it.
  const pixels = parts.filter((part) => part.pixels.length >= parts[0].pixels.length * 0.15).flatMap((part) => part.pixels);
  const box = { left: width, right: 0, top: height, bottom: 0 };
  const left = new Int32Array(height).fill(width);
  const right = new Int32Array(height).fill(-1);
  for (const i of pixels) {
    const x = i % width;
    const y = (i - x) / width;
    left[y] = Math.min(left[y], x);
    right[y] = Math.max(right[y], x);
    box.left = Math.min(box.left, x); box.right = Math.max(box.right, x);
    box.top = Math.min(box.top, y); box.bottom = Math.max(box.bottom, y);
  }
  // This low down it is the presenter's own legs, or furniture taken for a person.
  if (box.top > height * 0.6) return null;
  const tries: FramePoint[] = [];
  const add = (x: number, y: number) => { if (x >= 0 && x < width && !isOn(presenter, y * width + x)) tries.push({ x: x / width, y: y / height }); };
  // Clothes sit beside the skin, more often low down.
  for (const share of [0.75, 0.6, 0.9, 0.45, 0.25]) {
    const y = Math.round(box.top + (box.bottom - box.top) * share);
    if (right[y] < 0) continue;
    add(left[y] - Math.round(width * 0.04), y);
    add(right[y] + Math.round(width * 0.04), y);
    for (const across of [0.25, 0.5, 0.75]) add(Math.round(left[y] + (right[y] - left[y]) * across), y);
  }
  return { pixels, box, tries };
}

/**
 * How good a cut-out is: what it adds within reach of the person counts for it, what it adds further
 * away (the wall) counts against it. 0 when it does not hold them, holds too much or adds nothing.
 */
export function coverGain(touch: ArrayLike<number>, person: OtherPerson, presenter: ArrayLike<number>, width: number, height: number, point: FramePoint): number {
  const area = areaAt(touch, width, height, point);
  if (!area) return 0;
  const held = person.pixels.reduce((sum, i) => sum + (touch[i] > 0.5 ? 1 : 0), 0);
  if (held < person.pixels.length * 0.8) return 0;
  const { left, right, top, bottom } = person.box;
  const aside = width * 0.08;
  const below = bottom + height * 0.08;
  let near = 0;
  let far = 0;
  for (const i of area) {
    if (isOn(presenter, i)) continue;
    const x = i % width;
    const y = (i - x) / width;
    if (x >= left - aside && x <= right + aside && y >= top && y <= below) near += 1; else far += 1;
  }
  return near + far > width * height * 0.5 ? 0 : Math.max(0, (near - held - far * 2) / person.pixels.length);
}

type Touch = Readonly<{ width: number; height: number; people: Uint8Array; pixels: () => Uint8ClampedArray; at: (point: FramePoint) => Float32Array | null }>;

let loadingTouch: Promise<(source: CanvasImageSource, everyone: PersonCutout) => Touch | null> | null = null;
let loading: Promise<PresenterFinder> | null = null;

async function createTouch(): Promise<(source: CanvasImageSource, everyone: PersonCutout) => Touch | null> {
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
  return (source, everyone) => {
    const size = lookSize(source);
    const peopleContext = people.getContext("2d", { willReadFrequently: true });
    const frameContext = frame.getContext("2d");
    let shown: Uint8ClampedArray | null = null;
    if (!size || !peopleContext || !frameContext) return null;
    const { width, height } = size;
    for (const canvas of [frame, people]) if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    peopleContext.clearRect(0, 0, width, height);
    peopleContext.drawImage(everyone.mask, 0, 0, width, height);
    const pixels = peopleContext.getImageData(0, 0, width, height).data;
    const alpha = new Uint8Array(width * height);
    for (let i = 0; i < alpha.length; i += 1) alpha[i] = pixels[i * 4 + 3];
    frameContext.drawImage(source, 0, 0, width, height);
    return { width, height, people: alpha, pixels: () => (shown ??= frameContext.getImageData(0, 0, width, height).data), at: (point) => {
      let values: Float32Array | null = null;
      segmenter.segment(frame, { keypoint: point }, (result) => {
        const confidence = result.confidenceMasks?.at(-1);
        if (confidence && confidence.width === width && confidence.height === height) values = confidence.getAsFloat32Array().slice();
      });
      return values;
    } };
  };
}

function loadTouch() {
  loadingTouch ??= createTouch().catch((error: unknown) => { loadingTouch = null; throw error; });
  return loadingTouch;
}

function toCutout(canvas: HTMLCanvasElement, found: Readonly<{ alpha: Uint8ClampedArray<ArrayBuffer>; coverage: number; headTop: number }>, width: number, height: number): PersonCutout {
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  canvas.getContext("2d")?.putImageData(new ImageData(found.alpha, width, height), 0, 0);
  return { mask: canvas, coverage: found.coverage, headTop: found.headTop };
}

async function create(): Promise<PresenterFinder> {
  const look = await loadTouch();
  const mask = document.createElement("canvas");
  let cached: { time: number; source: CanvasImageSource; point?: FramePoint; value: PersonCutout | null } | null = null;
  return (source, everyone, point) => {
    const video = typeof HTMLVideoElement !== "undefined" && source instanceof HTMLVideoElement ? source : null;
    if (video && cached && cached.source === source && cached.time === video.currentTime && cached.point?.x === point?.x && cached.point?.y === point?.y) return cached.value;
    const touch = look(source, everyone);
    const seed = touch && presenterSeed(touch.people, touch.width, touch.height, point);
    const picked = seed && touch.at(seed);
    const found = picked && presenterMask(picked, touch.people, touch.width, touch.height);
    const value = found ? toCutout(mask, found, touch.width, touch.height) : null;
    if (video) cached = { time: video.currentTime, source, point, value };
    return value;
  };
}

export function loadPresenterFinder(): Promise<PresenterFinder> {
  loading ??= create().catch((error: unknown) => { loading = null; throw error; });
  return loading;
}

export type CoverFinder = (source: CanvasImageSource, everyone: PersonCutout, covers: readonly Cover[]) => PersonCutout | null;

/** Cuts out, as one mask, what a caption on the last step also goes behind. */
export async function loadCoverFinder(): Promise<CoverFinder> {
  const look = await loadTouch();
  const mask = document.createElement("canvas");
  let cached: { time: number; source: CanvasImageSource; key: string; value: PersonCutout | null } | null = null;
  return (source, everyone, covers) => {
    const time = typeof HTMLVideoElement !== "undefined" && source instanceof HTMLVideoElement ? source.currentTime : null;
    const key = JSON.stringify(covers);
    if (time !== null && cached && cached.source === source && cached.time === time && cached.key === key) return cached.value;
    const touch = look(source, everyone);
    let all: Uint8ClampedArray<ArrayBuffer> | null = null;
    for (const cover of touch ? covers : []) {
      const picked = touch!.at(cover);
      const found = picked && coverMask(picked, touch!.people, touch!.pixels(), touch!.width, touch!.height, cover);
      if (!found) continue;
      if (!all) all = found.alpha;
      else for (let i = 3; i < all.length; i += 4) all[i] = Math.max(all[i], found.alpha[i]);
    }
    if (touch && all) sealGaps(all, touch.people, touch.width, touch.height);
    const value = touch && all ? toCutout(mask, { alpha: all, coverage: 1, headTop: 0 }, touch.width, touch.height) : null;
    if (time !== null) cached = { time, source, key, value };
    return value;
  };
}

/** Something pointed at, with what it looks like now. */
export async function coverAt(source: CanvasImageSource, point: FramePoint): Promise<Cover> {
  const [everyone, look] = [await loadPersonFinder(), await loadTouch()];
  const people = everyone(source);
  const touch = people && look(source, people);
  const picked = touch?.at(point);
  const area = touch && picked && areaAt(picked, touch.width, touch.height, point);
  return { x: point.x, y: point.y, hand: true, ...(area ? lookOf(area, touch!.pixels(), touch!.width * touch!.height) : {}) };
}

/** Looks for the point that cuts out a person in an added picture with their clothes, at each moment. Null where there is none. */
export async function loadCoverSearch(presenterPoint?: FramePoint): Promise<(source: CanvasImageSource) => Cover | null> {
  const everyone = await loadPersonFinder();
  const look = await loadTouch();
  return (source) => {
    const people = everyone(source);
    const touch = people && look(source, people);
    if (!touch) return null;
    const { width, height } = touch;
    const seed = presenterSeed(touch.people, width, height, presenterPoint);
    const picked = seed && touch.at(seed);
    const own = picked && presenterMask(picked, touch.people, width, height);
    if (!own) return null;
    const presenter = new Uint8Array(width * height);
    for (let i = 0; i < presenter.length; i += 1) presenter[i] = own.alpha[i * 4 + 3];
    const other = otherPerson(touch.people, presenter, width, height);
    if (!other) return null;
    let best: Cover | null = null;
    let most = 0.03;
    for (const point of other.tries) {
      const values = touch.at(point);
      const gain = values ? coverGain(values, other, presenter, width, height, point) : 0;
      if (gain > most) { most = gain; best = { ...point, ...lookOf(areaAt(values!, width, height, point)!, touch.pixels(), width * height) }; }
    }
    return best;
  };
}
