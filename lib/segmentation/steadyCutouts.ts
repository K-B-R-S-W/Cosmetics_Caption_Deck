/**
 * Keeps cut-outs still from frame to frame in an export. The models look at one frame at a time, so a
 * mask can jump where nothing in the picture moved, and letters behind someone blink. Here the frames
 * around each one have a say too: at every point, those where the picture looks the same there.
 */
import type { Cover } from "../captions/depth";
import { MIN_PERSON_COVERAGE, type PersonCutout } from "../renderer/frameEffects";
import { lookSize, type PersonFinder } from "./personSegmenter";
import { partsOf, presenterSeed, type CoverFinder, type FramePoint, type PresenterFinder } from "./presenterFinder";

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

/** A picture card that slides in or fades away is not recognised: this many frames before and after it is, it counts as there. */
const CARD_BEFORE = 10;
const CARD_AFTER = 3;
/** How much lighter (0 to 255) than the frames around it a frame in a flash of light is. */
const FLASH = 12;

/** Only areas of at least this share of the frame are voted on: a person or half of one, not a hand passing. */
const VOTE_SHARE = 0.015;
/** The share of the frames around that it takes to change what was decided for the frame before. */
const VOTE_CHANGE = 0.75;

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

/** The average lightness of a picture, 0 to 255. */
export function lightness(colors: Uint8ClampedArray): number {
  let sum = 0;
  let seen = 0;
  for (let p = 0; p < colors.length; p += 4 * 97) { sum += colors[p] + colors[p + 1] + colors[p + 2]; seen += 3; }
  return sum / seen;
}

/** The darkest frames before and after one that is lighter than both, as in a flash of light; null when it is not. */
export function calmAround(light: readonly number[], own: number): readonly [number, number] | null {
  const darkest = (from: number, to: number) => {
    let best = -1;
    for (let n = from; n < to; n += 1) if (light[n] < light[own] - FLASH && (best < 0 || light[n] < light[best])) best = n;
    return best;
  };
  const before = darkest(0, own);
  const after = darkest(own + 1, light.length);
  return before >= 0 && after >= 0 ? [before, after] : null;
}

/**
 * Settles large areas that come and go within a few frames, such as a second person who counts as the
 * presenter in one frame and not in the next: most of the frames around decide, and what was decided for
 * the frame before (`last`, RGBA) stays unless nearly all of them say otherwise. An edge that moves goes
 * past a point once, so it is left alone. `masks` are in order of time. Changes `alpha` (RGBA).
 */
export function settleAreas(alpha: Uint8ClampedArray, masks: readonly (Uint8Array | null)[], width: number, height: number, last?: Uint8ClampedArray | null): void {
  if (masks.length < 3) return;
  const size = width * height;
  const least = size * VOTE_SHARE;
  const votes = new Uint8Array(size);
  const turns = new Uint8Array(size);
  masks.forEach((mask, n) => {
    const before = n ? masks[n - 1] : null;
    for (let i = 0; i < size; i += 1) {
      const on = mask !== null && mask[i] >= 128;
      if (on) votes[i] += 1;
      if (n && on !== (before !== null && before[i] >= 128)) turns[i] += 1;
    }
  });
  const unsure = new Uint8Array(size);
  let count = 0;
  for (let i = 0; i < size; i += 1) if (turns[i] >= 2) { unsure[i] = 1; count += 1; }
  if (count < least) return;
  for (const part of partsOf(unsure, null, width, height)) {
    if (part.pixels.length < least) continue;
    for (const i of part.pixels) {
      const need = !last ? 0.5 : last[i * 4 + 3] >= 128 ? 1 - VOTE_CHANGE : VOTE_CHANGE;
      alpha[i * 4 + 3] = votes[i] > masks.length * need ? 255 : 0;
    }
  }
}

type Found = Readonly<{ alpha: Uint8Array; width: number; height: number; coverage: number; headTop: number }>;
type Frame = { canvas: HTMLCanvasElement; found: Map<string, Found | null>; colors?: Uint8ClampedArray; light?: number; everyone?: PersonCutout | null; seed?: FramePoint | null };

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
  const decided = new Map<string, Readonly<{ key: string; index: number; alpha: Uint8ClampedArray }>>();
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
  const lightOf = (frame: Frame) => frame.light ??= lightness(colorsOf(frame));
  /**
   * Where the presenter is, following the one of the frame before until the picture cuts away. Picked
   * anew on every frame, it would jump from one person to another when there are several.
   */
  const seedOf = (index: number): FramePoint | null => {
    const frame = frames.get(index)!;
    if (frame.seed !== undefined) return frame.seed;
    const people = ask(frame, "everyone", () => null);
    const before = frames.get(index - 1);
    const known = before?.seed && !changed(colorsOf(frame), colorsOf(before)) ? before.seed : undefined;
    return frame.seed = people && presenterSeed(people.alpha, people.width, people.height, known);
  };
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
  const output = (kind: string, alpha: Uint8ClampedArray<ArrayBuffer>, w: number, h: number, headTop: number): PersonCutout => {
    let total = 0;
    for (let i = 3; i < alpha.length; i += 4) total += alpha[i];
    let canvas = outputs.get(kind);
    if (!canvas) outputs.set(kind, canvas = document.createElement("canvas"));
    return { mask: toCanvas(canvas, alpha, w, h), coverage: total / 255 / (w * h), headTop, pixels: alpha };
  };
  /** Picture cards, also just before they stand still and while they fade away. */
  const cards = (covers: readonly Cover[]): PersonCutout | null => {
    const key = `cover ${JSON.stringify(covers)}`;
    const near = Array.from({ length: CARD_BEFORE + CARD_AFTER + 1 }, (_, n) => n - CARD_AFTER).sort((a, b) => Math.abs(a) - Math.abs(b));
    for (const by of near) {
      const frame = frames.get(shown + by);
      const found = frame && ask(frame, key, (canvas, everyone) => finders.cover!(canvas, everyone, covers));
      if (found) return output("cards", withAlpha(found.alpha), found.width, found.height, 0);
    }
    return null;
  };
  const steady = (kind: string, key: string, find: (canvas: HTMLCanvasElement, everyone: PersonCutout, index: number) => PersonCutout | null): PersonCutout | null => {
    const now = frames.get(shown);
    if (!now) return null;
    const near = AROUND.flatMap((by) => frames.has(shown + by) ? [shown + by] : []);
    const around = near.map((index) => frames.get(index)!);
    const own = around.indexOf(now);
    const found = around.map((frame, n) => ask(frame, key, (canvas, everyone) => find(canvas, everyone, near[n])));
    const like = found[own] ?? found.find((item) => item);
    if (!like) return null;
    const { width: w, height: h } = like;
    let alpha: Uint8ClampedArray<ArrayBuffer>;
    const missed = missedBetween(around.map((frame) => ask(frame, "everyone", () => null)?.coverage ?? 0), own, MIN_PERSON_COVERAGE);
    // Only in a flash: someone moving is not missed. A hand can be missed while most of someone is found.
    const flash = [missed, calmAround(around.map(lightOf), own)].find((sides) => sides?.every((n) => changed(colorsOf(now), colorsOf(around[n]))));
    if (flash) {
      const [before, after] = flash.map((n) => found[n]?.alpha);
      const mine = found[own]?.alpha;
      alpha = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < w * h; i += 1) alpha[i * 4 + 3] = Math.max(mine?.[i] ?? 0, before?.[i] ?? 0, after?.[i] ?? 0);
    } else alpha = agree(around.map((frame, n) => ({ mask: found[n]?.alpha ?? null, colors: colorsOf(frame) })), own, placesOf(w, h));
    const before = decided.get(kind);
    const last = before && before.key === key && before.index === shown - 1 && before.alpha.length === alpha.length
      && !changed(colorsOf(now), colorsOf(frames.get(before.index)!)) ? before.alpha : null;
    // As far each way as the picture has not cut away.
    const same = (n: number) => n >= 0 && n < around.length && !changed(colorsOf(now), colorsOf(around[n]));
    let from = own;
    let to = own;
    while (same(from - 1)) from -= 1;
    while (same(to + 1)) to += 1;
    if (!flash) settleAreas(alpha, found.slice(from, to + 1).map((item) => item?.alpha ?? null), w, h, last);
    decided.set(kind, { key, index: shown, alpha });
    return output(kind, alpha, w, h, like.headTop);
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
      steady("presenter", `presenter ${point ? `${point.x},${point.y}` : ""}`, (canvas, everyone, index) => finders.presenter!(canvas, everyone, point ?? seedOf(index) ?? undefined))),
    cover: finders.cover && ((_source, _everyone, covers: readonly Cover[]) => {
      const boxes = covers.filter((cover) => cover.box);
      const others = covers.filter((cover) => !cover.box);
      const card = boxes.length ? cards(boxes) : null;
      const other = others.length ? steady("cover", `cover ${JSON.stringify(others)}`, (canvas, everyone) => finders.cover!(canvas, everyone, others)) : null;
      if (!card || !other) return card ?? other;
      const both = new Uint8ClampedArray(card.pixels!);
      for (let i = 3; i < both.length; i += 4) both[i] = Math.max(both[i], other.pixels![i]);
      const { width: w, height: h } = card.mask as HTMLCanvasElement;
      return output("covers", both, w, h, 0);
    }),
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
