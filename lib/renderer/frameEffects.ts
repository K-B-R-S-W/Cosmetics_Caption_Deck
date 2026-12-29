import type { Moment } from "../captions/renderEffects";

/** Where the person is in one frame: `mask` is opaque on the person. `headTop` is 0 to 1 of the height. */
/** `pixels`: the mask as RGBA, when known; reading it back from the canvas is slow. */
export type PersonCutout = Readonly<{ mask: CanvasImageSource; coverage: number; headTop: number; pixels?: Uint8ClampedArray }>;

/** Less of the frame than this is not a person worth cutting out (a product shot, a black closing screen). */
export const MIN_PERSON_COVERAGE = 0.08;

export const ZOOM_AMOUNT = 0.12;

/** A quick push in at the start of a key line, held, then eased back out before it ends. */
export function zoomAt(moments: readonly Moment[], time: number): number {
  const moment = moments.find((item) => time >= item.s && time < item.e);
  if (!moment) return 1;
  const ease = (t: number) => { const p = Math.min(1, Math.max(0, t)); return 1 - (1 - p) ** 3; };
  return 1 + ZOOM_AMOUNT * Math.min(ease((time - moment.s) / 0.25), ease((moment.e - time) / 0.25));
}
