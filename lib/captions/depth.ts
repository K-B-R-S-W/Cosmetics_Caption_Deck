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
const storedDepths = (document: Styled): Record<string, Step> | null => {
  const design = document.smartStyle?.design as Record<string, unknown> | undefined;
  const depths = resolveDepths(design?.depths);
  return Object.keys(depths).length ? depths : null;
};
const withDepths = <T extends Styled>(document: T, depths: Record<string, Step>): T =>
  ({ ...document, smartStyle: { ...document.smartStyle, design: { ...(document.smartStyle!.design as object), depths } } });

/** A copied caption sits where the one it was copied from does. */
export function copyDepth<T extends Styled>(document: T, fromId: string, toId: string): T {
  const depths = storedDepths(document);
  return depths?.[fromId] ? withDepths(document, { ...depths, [toId]: depths[fromId] }) : document;
}

/** Captions made by splitting or regrouping sit where the caption shown at that time did. */
export function carryDepths<T extends Styled & Readonly<{ cues: readonly CaptionCue[] }>>(before: Readonly<{ cues: readonly CaptionCue[] }>, after: T): T {
  if (before.cues === after.cues) return after;
  const depths = storedDepths(after);
  if (!depths) return after;
  const known = new Set(before.cues.map((cue) => cue.id));
  const added: Record<string, Step> = {};
  for (const cue of after.cues) {
    if (known.has(cue.id) || depths[cue.id]) continue;
    let best: CaptionCue | null = null;
    let most = 0;
    for (const old of before.cues) {
      const shared = Math.min(old.endMs, cue.endMs) - Math.max(old.startMs, cue.startMs);
      if (shared > most) { most = shared; best = old; }
    }
    if (best && depths[best.id]) added[cue.id] = depths[best.id];
  }
  return Object.keys(added).length ? withDepths(after, { ...depths, ...added }) : after;
}
