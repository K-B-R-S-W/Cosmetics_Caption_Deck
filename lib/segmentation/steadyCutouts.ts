/**
 * Keeps cut-outs still from frame to frame in an export. The models look at one frame at a time, so a
 * mask can jump where nothing in the picture moved, and letters behind someone blink. Here the frames
 * around each one have a say too: at every point, those where the picture looks the same there.
 */
import type { Cover } from "../captions/depth";
import { MIN_PERSON_COVERAGE, type PersonCutout } from "../renderer/frameEffects";
import { lookSize, type PersonFinder } from "./personSegmenter";
import type { CoverFinder, FramePoint, PresenterFinder } from "./presenterFinder";

/** Which frames have a say, counted from the one being drawn. */
export const AROUND = [-12, -9, -6, -4, -2, -1, 0, 1, 2, 4, 6, 9, 12] as const;
/** How many frames to read ahead. */
export const AHEAD = 12;
/** Colour differences (0 to 255) up to the first are the same thing; from the second on, something else. */
const SAME = 10;
const OTHER = 28;

/** Masks this close (0 to 255) agree, and the colours need not be compared. */
const CLOSE = 24;
/** A frame that finds less than this share of what frames on both sides find has missed someone, as in a flash of light. */
const MISSED = 0.85;

/** Four points at once, for skipping what is the same: nearly all of a mask is. */
const inFours = (points: Uint8Array) => new Uint32Array(points.buffer, points.byteOffset, points.length >> 2);

function markApart(apart: Uint8Array, mine: Uint8Array, mask: Uint8Array): void {
  const a = inFours(mine);
  const b = inFours(mask);
  for (let four = 0; four <= a.length; four += 1) {
    if (four < a.length && a[four] === b[four]) continue;
    const end = Math.min(apart.length, four * 4 + 4);
    for (let i = four * 4; i < end; i += 1) {
      const by = mine[i] - mask[i];
      if (by > CLOSE || by < -CLOSE) apart[i] = 1;
    }
  }
}

export type Say = Readonly<{ mask: Uint8Array | null; colors: Uint8ClampedArray }>;

/**
 * The mask that frames looking the same agree on, point by point. `frames[own]` is the one being drawn;
 * null masks say "nobody here". Colours are RGBA, `at` gives the colour's place for each point of the mask.
 */
export function agree(frames: readonly Say[], own: number, at: Int32Array): Uint8ClampedArray<ArrayBuffer> {
  const size = at.length;
  const alpha = new Uint8ClampedArray(size * 4);
  const none = new Uint8Array(size);
  const masks = frames.map((frame) => frame.mask ?? none);
  const colors = frames.map((frame) => frame.colors);
  const count = frames.length;
  const mine = masks[own];
  const now = colors[own];
  // One mask after the other: this runs over every point of every frame.
  const apart = new Uint8Array(size);
  for (const mask of masks) if (mask !== mine) markApart(apart, mine, mask);
  const apartFours = inFours(apart);
  const mineFours = inFours(mine);
  for (let i = 0; i < size; i += 1) {
    if (i % 4 === 0 && apartFours[i >> 2] === 0 && mineFours[i >> 2] === 0) { i += 3; continue; }
    if (!apart[i]) { alpha[i * 4 + 3] = mine[i]; continue; }
    const p = at[i];
    let sum = 0;
    let weight = 0;
    for (let n = 0; n < count; n += 1) {
      const other = colors[n];
      const r = Math.abs(now[p] - other[p]);
      const g = Math.abs(now[p + 1] - other[p + 1]);
      const b = Math.abs(now[p + 2] - other[p + 2]);
      const most = r > g ? (r > b ? r : b) : g > b ? g : b;
      if (most >= OTHER) continue;
      const say = most <= SAME ? 1 : (OTHER - most) / (OTHER - SAME);
      weight += say;
      sum += say * masks[n][i];
    }
    // Half or more decides, with a soft edge left.
    const v = Math.min(1, Math.max(0, (sum / weight / 255 - 0.25) / 0.5));
    alpha[i * 4 + 3] = 255 * v * v * (3 - 2 * v);
  }
  return alpha;
}

/**
 * The nearest frames before and after that see someone this one misses, or null when it misses nobody.
 * With someone on one side only, the picture has cut away from them.
 */
export function missedBetween(coverage: readonly number[], own: number, least: number): readonly [number, number] | null {
  const seen = (n: number) => coverage[n] >= least && coverage[own] < coverage[n] * MISSED;
  let before = own - 1;
  while (before >= 0 && !seen(before)) before -= 1;
  let after = own + 1;
  while (after < coverage.length && !seen(after)) after += 1;
  return before >= 0 && after < coverage.length ? [before, after] : null;
}

/** Whether most of the picture has other colours: a flash of light, or another shot. */
export function changed(now: Uint8ClampedArray, other: Uint8ClampedArray): boolean {
  let seen = 0;
  let unlike = 0;
  for (let p = 0; p < now.length; p += 4 * 97) {
    seen += 1;
    if (Math.max(Math.abs(now[p] - other[p]), Math.abs(now[p + 1] - other[p + 1]), Math.abs(now[p + 2] - other[p + 2])) >= OTHER) unlike += 1;
  }
  return unlike > seen / 2;
}

type Found = Readonly<{ alpha: Uint8Array; width: number; height: number; coverage: number; headTop: number }>;
type Frame = { canvas: HTMLCanvasElement; found: Map<string, Found | null>; colors?: Uint8ClampedArray; everyone?: PersonCutout | null };

export type Finders = Readonly<{ person: PersonFinder; presenter?: PresenterFinder; cover?: CoverFinder }>;
export type SteadyCutouts = Finders & Readonly<{
  /** Adds the next frame of the video, in order. `draw` puts it on a small canvas. */
  add: (draw: (context: CanvasRenderingContext2D) => void) => void;
  /** Says which frame is being drawn. */
  show: (index: number) => void;
}>;

export function steadyCutouts(finders: Finders, videoWidth: number, videoHeight: number): SteadyCutouts {
  const { width, height } = lookSize({ width: videoWidth, height: videoHeight } as HTMLCanvasElement)!;
  const frames = new Map<number, Frame>();
  const spare: HTMLCanvasElement[] = [];
  const scratch = document.createElement("canvas");
  const outputs = new Map<string, HTMLCanvasElement>();
  let added = 0;
  let shown = 0;
  const places = new Map<string, Int32Array>();

  const read = (source: CanvasImageSource, w: number, h: number): Uint8ClampedArray => {
    if (scratch.width !== w || scratch.height !== h) { scratch.width = w; scratch.height = h; }
    const context = scratch.getContext("2d", { willReadFrequently: true })!;
    context.clearRect(0, 0, w, h);
    context.drawImage(source, 0, 0, w, h);
    return context.getImageData(0, 0, w, h).data;
  };
  const keep = (cutout: PersonCutout | null): Found | null => {
    if (!cutout) return null;
    const { width: w, height: h } = cutout.mask as HTMLCanvasElement;
    const pixels = cutout.pixels ?? read(cutout.mask, w, h);
    const alpha = new Uint8Array(w * h);
    for (let i = 0; i < alpha.length; i += 1) alpha[i] = pixels[i * 4 + 3];
    // The finder draws its next answer on the same canvas, so the pixels are kept.
    return { alpha, width: w, height: h, coverage: cutout.coverage, headTop: cutout.headTop };
  };
  /** Runs once for each frame and question, however many frames ask. */
  const ask = (frame: Frame, key: string, find: (canvas: HTMLCanvasElement, everyone: PersonCutout) => PersonCutout | null): Found | null => {
    const known = frame.found.get(key);
    if (known !== undefined) return known;
    if (frame.everyone === undefined) {
      const everyone = finders.person(frame.canvas);
      const found = keep(everyone);
      frame.found.set("everyone", found);
      frame.everyone = found && { ...everyone!, mask: toCanvas(document.createElement("canvas"), withAlpha(found.alpha), found.width, found.height) };
    }
    if (key === "everyone") return frame.found.get(key)!;
    const found = frame.everyone ? keep(find(frame.canvas, frame.everyone)) : null;
    frame.found.set(key, found);
    return found;
  };
  const colorsOf = (frame: Frame) => frame.colors ??= read(frame.canvas, width, height);
  /** Where in a frame's colours each point of a mask of this size is. */
  const placesOf = (w: number, h: number): Int32Array => {
    const size = `${w}x${h}`;
    let list = places.get(size);
    if (!list) {
      places.set(size, list = new Int32Array(w * h));
      for (let i = 0; i < list.length; i += 1) {
        const x = Math.floor((((i % w) + 0.5) / w) * width);
        list[i] = (Math.floor(((Math.floor(i / w) + 0.5) / h) * height) * width + x) * 4;
      }
    }
    return list;
  };
  const steady = (kind: string, key: string, find: Parameters<typeof ask>[2]): PersonCutout | null => {
    const now = frames.get(shown);
    if (!now) return null;
    const around = AROUND.flatMap((by) => frames.get(shown + by) ?? []);
    const own = around.indexOf(now);
    const found = around.map((frame) => ask(frame, key, find));
    const like = found[own] ?? found.find((item) => item);
    if (!like) return null;
    const { width: w, height: h } = like;
    let alpha: Uint8ClampedArray<ArrayBuffer>;
    const missed = missedBetween(around.map((frame) => ask(frame, "everyone", find)?.coverage ?? 0), own, MIN_PERSON_COVERAGE);
    // Only in a flash: someone moving is not missed.
    if (missed?.every((n) => changed(colorsOf(now), colorsOf(around[n])))) {
      const [before, after] = missed.map((n) => found[n]?.alpha);
      alpha = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < w * h; i += 1) alpha[i * 4 + 3] = Math.max(before?.[i] ?? 0, after?.[i] ?? 0);
    } else alpha = agree(around.map((frame, n) => ({ mask: found[n]?.alpha ?? null, colors: colorsOf(frame) })), own, placesOf(w, h));
    let total = 0;
    for (let i = 3; i < alpha.length; i += 4) total += alpha[i];
    let canvas = outputs.get(kind);
    if (!canvas) outputs.set(kind, canvas = document.createElement("canvas"));
    return { mask: toCanvas(canvas, alpha, w, h), coverage: total / 255 / (w * h), headTop: like.headTop };
  };

  return {
    add(draw) {
      const canvas = spare.pop() ?? document.createElement("canvas");
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
      draw(canvas.getContext("2d")!);
      frames.set(added, { canvas, found: new Map() });
      added += 1;
    },
    show(index) {
      shown = index;
      for (const [at, frame] of frames) if (at < index + AROUND[0]) { frames.delete(at); spare.push(frame.canvas); }
    },
    person: () => steady("everyone", "everyone", () => null),
    presenter: finders.presenter && ((_source, _everyone, point?: FramePoint) =>
      steady("presenter", `presenter ${point ? `${point.x},${point.y}` : ""}`, (canvas, everyone) => finders.presenter!(canvas, everyone, point))),
    cover: finders.cover && ((_source, _everyone, covers: readonly Cover[]) =>
      steady("cover", `cover ${JSON.stringify(covers)}`, (canvas, everyone) => finders.cover!(canvas, everyone, covers))),
  };
}

function withAlpha(alpha: Uint8Array): Uint8ClampedArray<ArrayBuffer> {
  const pixels = new Uint8ClampedArray(alpha.length * 4);
  for (let i = 0; i < alpha.length; i += 1) pixels[i * 4 + 3] = alpha[i];
  return pixels;
}

function toCanvas(canvas: HTMLCanvasElement, pixels: Uint8ClampedArray<ArrayBuffer>, width: number, height: number): HTMLCanvasElement {
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  canvas.getContext("2d")!.putImageData(new ImageData(pixels, width, height), 0, 0);
  return canvas;
}
