/**
 * Picking and moving Smart Styles pieces on the preview: captions and words drawn by an
 * instruction, titles behind the person and offer badges. Pure geometry, so it can be tested.
 */
import { BADGE_CORNERS, type BadgeCorner, type DesignSettings } from "../captions/design";
import { RANGES, type RuleStyle } from "../captions/scene";
import type { Hit } from "../renderer/canvasRenderer";

export type StageEdit =
  /** `scale` resizes the words and every keyframe step together, so what is seen always changes. */
  /** `fit` starts steps from the size they are shown at, when the frame held them back. */
  | Readonly<{ kind: "rule"; id: string; patch: Readonly<Pick<RuleStyle, "x" | "y" | "size" | "rotation"> & { scale?: number; fit?: number }> }>
  | Readonly<{ kind: "title"; id: string; y: number }>
  | Readonly<{ kind: "badge"; id: string; corner: BadgeCorner }>;

/** Extra room around small things, in canvas pixels, so they are easy to grab. */
const GRAB = 12;

/** The topmost thing drawn under a point, allowing for its tilt. */
export function hitAt(hits: readonly Hit[], x: number, y: number): Hit | null {
  for (let i = hits.length - 1; i >= 0; i -= 1) {
    const hit = hits[i];
    const turn = (-hit.rotation * Math.PI) / 180;
    const dx = x - hit.centerX;
    const dy = y - hit.centerY;
    const lx = dx * Math.cos(turn) - dy * Math.sin(turn);
    const ly = dx * Math.sin(turn) + dy * Math.cos(turn);
    if (Math.abs(lx) <= hit.width / 2 + GRAB && Math.abs(ly) <= hit.height / 2 + GRAB) return hit;
  }
  return null;
}

const clamp = (value: number, [min, max]: readonly [number, number]) => Math.min(max, Math.max(min, value));
const round = (value: number, places: number) => Math.round(value * 10 ** places) / 10 ** places;

/** The corner of the frame nearest to a point. */
export function nearestCorner(x: number, y: number, width: number, height: number): BadgeCorner {
  const corner = `${y < height / 2 ? "top" : "bottom"}-${x < width / 2 ? "left" : "right"}`;
  return BADGE_CORNERS.find((item) => item === corner) ?? "top-right";
}

/** Values kept inside the ranges an instruction allows. */
export function cleanPatch(patch: Readonly<Pick<RuleStyle, "x" | "y" | "size" | "rotation">>): Pick<RuleStyle, "x" | "y" | "size" | "rotation"> {
  const out: Record<string, number> = {};
  if (patch.x !== undefined) out.x = round(clamp(patch.x, RANGES.x), 3);
  if (patch.y !== undefined) out.y = round(clamp(patch.y, RANGES.y), 3);
  if (patch.size !== undefined) out.size = round(clamp(patch.size, RANGES.size), 2);
  if (patch.rotation !== undefined) out.rotation = Math.round(clamp(patch.rotation, RANGES.rotation));
  return out;
}

/**
 * A move made on the preview carries the keyframe steps with it: otherwise a step that sets its
 * own size or place would undo the move as soon as it is reached.
 */
function movedStyle(style: RuleStyle, patch: Pick<RuleStyle, "x" | "y" | "size" | "rotation">): RuleStyle {
  if (!style.keys?.length) return { ...style, ...patch };
  const ratio = patch.size !== undefined ? patch.size / (style.size ?? 1) : 1;
  const shift = (field: "x" | "y" | "rotation", fallback: number) => (patch[field] !== undefined ? patch[field]! - (style[field] ?? fallback) : 0);
  const dx = shift("x", 0.5);
  const dy = shift("y", 0.5);
  const turn = shift("rotation", 0);
  const keys = style.keys.map((key) => {
    const moved = { ...key };
    if (key.size !== undefined) moved.size = round(clamp(key.size * ratio, RANGES.size), 2);
    if (key.x !== undefined) moved.x = round(clamp(key.x + dx, RANGES.x), 3);
    if (key.y !== undefined) moved.y = round(clamp(key.y + dy, RANGES.y), 3);
    if (key.rotation !== undefined) moved.rotation = Math.round(clamp(key.rotation + turn, RANGES.rotation));
    return moved;
  });
  return { ...style, ...patch, keys };
}

/** Every size in an instruction, its own and each step's, times `scale`. */
function scaledStyle(style: RuleStyle, scale: number, fit = 1): RuleStyle {
  const size = (value: number, by = scale) => round(clamp(value * by, RANGES.size), 2);
  return {
    ...style, size: size(style.size ?? 1),
    ...(style.keys ? { keys: style.keys.map((key) => (key.size === undefined ? key : { ...key, size: size(key.size, scale * fit) })) } : {}),
  };
}

/** The design with one move applied: used for the live preview while dragging, and to save. */
export function applyStageEdit(design: DesignSettings, edit: StageEdit | null): DesignSettings {
  if (!edit) return design;
  switch (edit.kind) {
    case "rule":
      return { ...design, rules: design.rules.map((rule) => {
        if (rule.id !== edit.id) return rule;
        const { scale, fit, ...patch } = edit.patch;
        const kept = fit !== undefined && Number.isFinite(fit) && fit > 0 && fit <= 1 ? fit : 1;
        const scaled = scale !== undefined && Number.isFinite(scale) && scale > 0 ? scaledStyle(rule.style, scale, kept) : rule.style;
        return { ...rule, style: movedStyle(scaled, cleanPatch(patch)) };
      }) };
    case "title":
      return { ...design, behind: design.behind.map((title) => (title.cueId === edit.id ? { ...title, y: round(clamp(edit.y, [0.05, 0.6]), 3) } : title)) };
    case "badge":
      return { ...design, badges: design.badges.map((badge) => (badge.id === edit.id ? { ...badge, corner: edit.corner } : badge)) };
  }
}

/** Degrees from the centre to a point, measured like a clock hand from straight up. */
export const angleOf = (cx: number, cy: number, x: number, y: number) => (Math.atan2(x - cx, cy - y) * 180) / Math.PI;
