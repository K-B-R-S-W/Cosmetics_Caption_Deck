/**
 * How far back each caption sits in the picture: in front of everyone, behind the presenter but over
 * a picture added to the video, or behind everyone. Kept per caption in `smartStyle.design.depths`,
 * over whatever an instruction says, and drawn the same way in preview and export.
 */
import type { CaptionCue, ProjectDocument } from "./document";
import type { DesignSettings } from "./design";

/** Front first: "Send backward" moves one place along. */
export const STEPS = ["front", "middle", "behind"] as const;
export type Step = typeof STEPS[number];
export const STEP_LABELS: Readonly<Record<Step, string>> = {
  front: "In front of everything", middle: "Behind the presenter", behind: "Behind the presenter and people in added pictures",
};
export const MAX_DEPTHS = 2000;

/** Titles behind the person belong to a caption but move on their own. */
export const titleKey = (cueId: string) => `title:${cueId}`;

export function resolveDepths(raw: unknown): Record<string, Step> {
  const out: Record<string, Step> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>).slice(0, MAX_DEPTHS)) {
    const step = STEPS.find((item) => item === value);
    if (key && key !== "__proto__" && step) out[key] = step;
  }
  return out;
}

/**
 * A point on something the last step also goes behind, 0 to 1 of the frame: clothes and towels the
 * person model misses. `size` (share of the frame) and `color` say what was there, so it is left out
 * once the picture has gone. `hand` when it was pointed at. `box` (left, top, right, bottom) for a
 * picture card, which needs no model. `own` for parts of the presenter the person model misses.
 */
export type Cover = Readonly<{
  x: number; y: number; size?: number; color?: readonly [number, number, number]; hand?: true;
  box?: readonly [number, number, number, number]; own?: true; early?: true;
}>;
/** By caption. An empty list: looked at, and nothing found. `early` on a cover: pointed at before the caption was looked at. */
export type Covers = Readonly<Record<string, readonly Cover[]>>;
/** Each one is cut out again on every frame. */
export const MAX_COVERS = 6;

export function resolveCovers(raw: unknown): Record<string, readonly Cover[]> {
  const out: Record<string, readonly Cover[]> = {};
  if (!raw || typeof raw !== "object") return out;
  const upTo = (value: unknown, most: number): value is number => typeof value === "number" && value >= 0 && value <= most;
  for (const [key, list] of Object.entries(raw as Record<string, unknown>).slice(0, MAX_DEPTHS)) {
    if (!key || key === "__proto__" || !Array.isArray(list)) continue;
    out[key] = list.flatMap((item: unknown): Cover[] => {
      const { x, y, size, color, hand, box, own, early } = (item ?? {}) as Record<string, unknown>;
      if (!upTo(x, 1) || !upTo(y, 1)) return [];
      const known = upTo(size, 1) && Array.isArray(color) && color.length === 3 && color.every((part) => upTo(part, 255));
      const boxed = Array.isArray(box) && box.length === 4 && box.every((part) => upTo(part, 1)) && box[0] < box[2] && box[1] < box[3];
      return [{ x, y, ...(boxed ? { box: box as unknown as [number, number, number, number] } : {}), ...(own === true ? { own: true as const } : {}), ...(known ? { size, color: color as unknown as [number, number, number] } : {}), ...(hand === true ? { hand: true as const } : {}), ...(early === true ? { early: true as const } : {}) }];
    }).slice(0, MAX_COVERS);
  }
  return out;
}

/** Whether a caption was looked at for what it goes behind. Pointing at something does not count. */
export const lookedAt = (design: DesignSettings, key: string): boolean =>
  design.covers?.[key] !== undefined && !design.covers[key].some((cover) => cover.early);

/** Adds something pointed at, in place of the oldest when there are too many. */
export const addCover = (design: DesignSettings, key: string, cover: Cover): DesignSettings => {
  const item: Cover = lookedAt(design, key) ? cover : { ...cover, early: true };
  return { ...design, covers: { ...design.covers, [key]: [...(design.covers?.[key] ?? []), item].slice(-MAX_COVERS) } };
};

/** Fills in what a point looks like, unless it has been taken away since. */
export const describeCover = (design: DesignSettings, key: string, cover: Cover): DesignSettings =>
  design.covers?.[key] ? { ...design, covers: { ...design.covers, [key]: design.covers[key].map((item) => item.x === cover.x && item.y === cover.y ? { ...cover, ...(item.early ? { early: true as const } : {}) } : item) } } : design;

/** The covers in use: only a caption on the last step has them. */
export const coversOf = (design: DesignSettings, keys: readonly string[]): Cover[] =>
  keys.flatMap((key) => stepOf(design, key) === "behind" ? design.covers?.[key] ?? [] : []);

/** Picture cards in front of the presenter: a caption on the middle step goes over them. */
export const cardsOf = (design: DesignSettings, keys: readonly string[]): Cover[] =>
  keys.flatMap((key) => stepOf(design, key) === "middle" ? (design.covers?.[key] ?? []).filter((cover) => cover.box) : []);

/** Where a caption (or a title, by `titleKey`) sits without a choice of its own. */
function inheritedStep(design: DesignSettings, key: string): Step {
  if (key.startsWith("title:")) return "behind";
  const rule = design.rules.find((item) => item.target.kind === "words" && item.target.cueId === key && item.style.depth)
    ?? design.rules.find((item) => item.target.kind === "all");
  const depth = rule?.style.depth ?? "front";
  // "Behind, then to the front" ends in front.
  return depth === "behind-to-front" ? "front" : depth;
}

export const stepOf = (design: DesignSettings, key: string): Step => design.depths?.[key] ?? inheritedStep(design, key);

/** The step one place forward (-1) or backward (+1), or null at either end. */
export const nextStep = (step: Step, by: -1 | 1): Step | null => STEPS[STEPS.indexOf(step) + by] ?? null;

/** Puts captions on one step. A choice that says the same as the instructions is not kept, except over a moving one. */
export function withStep(design: DesignSettings, keys: readonly string[], step: Step): DesignSettings {
  const depths: Record<string, Step> = { ...design.depths };
  const moving = design.rules.some((rule) => rule.style.depth === "behind-to-front");
  for (const key of keys) {
    if (!moving && inheritedStep(design, key) === step) delete depths[key];
    else depths[key] = step;
  }
  const { depths: _old, ...rest } = design;
  return Object.keys(depths).length ? { ...rest, depths } : rest;
}

type Styled = Pick<ProjectDocument, "smartStyle">;
type Places = Readonly<{ depths: Record<string, Step>; covers: Record<string, readonly Cover[]> }>;
const byHand = (covers: readonly Cover[] | undefined): boolean => Boolean(covers?.some((cover) => cover.hand));
const placed = (places: Places, id: string): boolean => Boolean(places.depths[id]) || byHand(places.covers[id]);
const placesOf = (document: Styled): Places | null => {
  const design = document.smartStyle?.design as Record<string, unknown> | undefined;
  const depths = resolveDepths(design?.depths);
  const covers = resolveCovers(design?.covers);
  // An instruction for every caption sends them back without `depths`; what was pointed at still counts.
  return Object.keys(depths).length || Object.values(covers).some(byHand) ? { depths, covers } : null;
};
/** Gives captions (by id, from the one they came from) the same step and cover. */
function withPlaces<T extends Styled>(document: T, places: Places, from: Readonly<Record<string, string>>): T {
  const depths = { ...places.depths };
  const covers = { ...places.covers };
  for (const [id, source] of Object.entries(from)) {
    if (depths[source]) depths[id] = depths[source];
    // One that was found is looked for again; one that was pointed at is kept.
    if (byHand(covers[source])) covers[id] = covers[source];
  }
  return { ...document, smartStyle: { ...document.smartStyle, design: { ...(document.smartStyle!.design as object), ...(Object.keys(depths).length ? { depths } : {}), ...(Object.keys(covers).length ? { covers } : {}) } } };
}

/** A copied caption sits where the one it was copied from does. */
export function copyDepth<T extends Styled>(document: T, fromId: string, toId: string): T {
  const places = placesOf(document);
  return places && placed(places, fromId) ? withPlaces(document, places, { [toId]: fromId }) : document;
}

/** Captions made by splitting or regrouping sit where the caption shown at that time did. */
export function carryDepths<T extends Styled & Readonly<{ cues: readonly CaptionCue[] }>>(before: Readonly<{ cues: readonly CaptionCue[] }>, after: T): T {
  if (before.cues === after.cues) return after;
  const places = placesOf(after);
  if (!places) return after;
  const known = new Set(before.cues.map((cue) => cue.id));
  const from: Record<string, string> = {};
  for (const cue of after.cues) {
    if (known.has(cue.id) || placed(places, cue.id)) continue;
    let most = 0;
    let best: string | null = null;
    for (const old of before.cues) {
      const shared = Math.min(old.endMs, cue.endMs) - Math.max(old.startMs, cue.startMs);
      if (shared > most) { most = shared; best = old.id; }
    }
    if (best && placed(places, best)) from[cue.id] = best;
  }
  return Object.keys(from).length ? withPlaces(after, places, from) : after;
}
