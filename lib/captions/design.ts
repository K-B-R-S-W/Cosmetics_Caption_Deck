/**
 * Design add-ons. A template is one layout, one look and one motion; extras (zoom, progress bar,
 * background, sound, badges, titles behind the person) sit beside them. All of it is plain data kept
 * inside the v18 `smartStyle` container, and drawn by the same renderer for preview and export.
 */

import { isEnglishFontId, isUnicodeSinhalaFontId } from "../fonts/fontInventory";
import { SCENE_LIMITS, resolveRules, type Rule } from "./scene";

export const LAYOUTS = ["standard", "two-level", "one-word", "lower-bar", "stacked-left"] as const;
export const LOOKS = ["none", "gold-3d", "clean", "neon", "marker", "gradient", "brand"] as const;
export const MOTIONS = ["none", "pop", "slide-up", "punch", "typewriter"] as const;
export const BACKGROUNDS = ["off", "dim", "blur"] as const;
export const BADGE_CORNERS = ["top-left", "top-right", "bottom-left", "bottom-right"] as const;

export type Layout = typeof LAYOUTS[number];
export type Look = typeof LOOKS[number];
export type Motion = typeof MOTIONS[number];
export type Background = typeof BACKGROUNDS[number];
export type BadgeCorner = typeof BADGE_CORNERS[number];

export const LAYOUT_LABELS: Readonly<Record<Layout, string>> = {
  standard: "Standard", "two-level": "Two-level", "one-word": "One word", "lower-bar": "Lower bar", "stacked-left": "Stacked left",
};
export const LOOK_LABELS: Readonly<Record<Look, string>> = {
  none: "My style", "gold-3d": "3D gold", clean: "Clean white", neon: "Neon", marker: "Marker box", gradient: "Gradient", brand: "Cosmetics.lk",
};
export const MOTION_LABELS: Readonly<Record<Motion, string>> = {
  none: "None", pop: "Pop", "slide-up": "Slide up", punch: "Punch", typewriter: "Typewriter",
};
export const BACKGROUND_LABELS: Readonly<Record<Background, string>> = { off: "Normal", dim: "Dim", blur: "Blur" };
export const BADGE_CORNER_LABELS: Readonly<Record<BadgeCorner, string>> = {
  "top-left": "Top left", "top-right": "Top right", "bottom-left": "Bottom left", "bottom-right": "Bottom right",
};

/** Cosmetics.lk brand kit: the copper used across the app, with a light and a deep shade. */
export const BRAND = { copper: "#c08457", light: "#f6d7bd", deep: "#4a2a14" } as const;

export type Badge = Readonly<{ id: string; text: string; startMs: number; endMs: number; corner: BadgeCorner }>;
/** A short title drawn behind the person while its caption is on screen. `y` is its centre, 0 to 1 of the height. */
export type BehindTitle = Readonly<{ cueId: string; text: string; y: number }>;

export type DesignSettings = Readonly<{
  layout: Layout;
  look: Look;
  motion: Motion;
  zoom: boolean;
  progress: boolean;
  background: Background;
  sound: boolean;
  behind: readonly BehindTitle[];
  badges: readonly Badge[];
  /** Instructions written by a prompt or by hand. */
  rules: readonly Rule[];
  /** Checkpoints: the design after each prompt, so any of them can be brought back. */
  versions: readonly Version[];
  badgeColor?: string;
  barColor?: string;
}>;

/** The parts of a design a prompt can change, kept as one checkpoint. */
export type Snapshot = Pick<DesignSettings, "layout" | "look" | "motion" | "zoom" | "progress" | "background" | "sound" | "rules">;
export type Version = Readonly<{ id: string; label: string; state: Snapshot }>;

export const snapshotOf = (design: DesignSettings): Snapshot => ({
  layout: design.layout, look: design.look, motion: design.motion, zoom: design.zoom,
  progress: design.progress, background: design.background, sound: design.sound, rules: design.rules,
});

export const sameSnapshot = (a: Snapshot, b: Snapshot) => JSON.stringify(a) === JSON.stringify(b);

const limited = (versions: Version[]) =>
  // The starting point is always kept; the oldest checkpoints after it make room.
  versions.length > SCENE_LIMITS.maxVersions ? [versions[0], ...versions.slice(1 - SCENE_LIMITS.maxVersions)] : versions;

/** Brings a checkpoint back. Hand edits that no checkpoint holds are kept as one first. */
export function restoreVersion(design: DesignSettings, version: Version, stamp = Date.now()): DesignSettings {
  const now = snapshotOf(design);
  const held = design.versions.some((item) => sameSnapshot(item.state, now));
  const versions = held ? design.versions : limited([...design.versions, { id: `v${stamp}-e`, label: "Your edits", state: now }]);
  return { ...design, ...version.state, versions };
}

/** Adds a checkpoint for `after`, first keeping `before` if no checkpoint holds it yet (hand edits). */
export function withCheckpoint(design: DesignSettings, after: Snapshot, label: string, stamp = Date.now()): DesignSettings {
  const versions = [...design.versions];
  const before = snapshotOf(design);
  const last = versions.at(-1);
  if (!last) versions.push({ id: `v${stamp}-0`, label: "Before prompts", state: before });
  else if (!sameSnapshot(last.state, before)) versions.push({ id: `v${stamp}-e`, label: "Your edits", state: before });
  versions.push({ id: `v${stamp}`, label: label.slice(0, SCENE_LIMITS.maxLabel), state: after });
  return { ...design, ...after, versions: limited([...versions]) };
}

export const DEFAULT_DESIGN: DesignSettings = {
  layout: "standard", look: "none", motion: "none", zoom: false, progress: false, background: "off", sound: false, behind: [], badges: [], rules: [], versions: [],
};

export const DESIGN_LIMITS = { maxBehind: 40, maxBadges: 30, maxTitleChars: 24, maxBadgeChars: 40, titleMinY: 0.08, titleMaxY: 0.45, titleDefaultY: 0.16 } as const;

const pick = <T extends string>(options: readonly T[], value: unknown, fallback: T): T => options.find((option) => option === value) ?? fallback;
const finite = (value: unknown, fallback: number) => (typeof value === "number" && Number.isFinite(value) ? value : fallback);

/** Stored values may be missing, old or damaged, so everything is checked and clamped. */
export function resolveDesign(raw: unknown): DesignSettings {
  if (!raw || typeof raw !== "object") return DEFAULT_DESIGN;
  const d = raw as Record<string, unknown>;
  const behind = (Array.isArray(d.behind) ? d.behind : []).flatMap((entry): BehindTitle[] => {
    const item = entry as Record<string, unknown> | null;
    if (!item || typeof item.cueId !== "string" || typeof item.text !== "string" || !item.text.trim()) return [];
    return [{ cueId: item.cueId, text: item.text.trim().slice(0, DESIGN_LIMITS.maxTitleChars),
      y: Math.min(DESIGN_LIMITS.titleMaxY, Math.max(DESIGN_LIMITS.titleMinY, finite(item.y, DESIGN_LIMITS.titleDefaultY))) }];
  }).slice(0, DESIGN_LIMITS.maxBehind);
  const badges = (Array.isArray(d.badges) ? d.badges : []).flatMap((entry): Badge[] => {
    const item = entry as Record<string, unknown> | null;
    if (!item || typeof item.id !== "string" || typeof item.text !== "string") return [];
    const startMs = Math.max(0, finite(item.startMs, 0));
    const endMs = finite(item.endMs, 0);
    if (!(endMs > startMs)) return [];
    return [{ id: item.id, text: item.text.slice(0, DESIGN_LIMITS.maxBadgeChars), startMs, endMs, corner: pick(BADGE_CORNERS, item.corner, "top-right") }];
  }).slice(0, DESIGN_LIMITS.maxBadges);
  const versions = (Array.isArray(d.versions) ? d.versions : []).flatMap((entry): Version[] => {
    const item = entry as Record<string, unknown> | null;
    if (!item || typeof item.id !== "string" || typeof item.label !== "string" || !item.state || typeof item.state !== "object") return [];
    return [{ id: item.id, label: item.label.slice(0, SCENE_LIMITS.maxLabel), state: snapshotOf(resolveDesign({ ...(item.state as object), versions: [] })) }];
  }).slice(-SCENE_LIMITS.maxVersions);
  const hex = (value: unknown) => (typeof value === "string" && /^#[0-9a-f]{6}$/iu.test(value) ? value : undefined);
  const badgeColor = hex(d.badgeColor);
  const barColor = hex(d.barColor);
  return {
    ...(badgeColor ? { badgeColor } : {}), ...(barColor ? { barColor } : {}),
    rules: resolveRules(d.rules),
    versions,
    layout: pick(LAYOUTS, d.layout, "standard"),
    look: pick(LOOKS, d.look, "none"),
    motion: pick(MOTIONS, d.motion, "none"),
    zoom: d.zoom === true,
    progress: d.progress === true,
    background: pick(BACKGROUNDS, d.background, "off"),
    sound: d.sound === true,
    behind,
    badges,
  };
}

export const isDefaultDesign = (design: DesignSettings) =>
  design.layout === "standard" && design.look === "none" && design.motion === "none" && !design.zoom && !design.progress &&
  design.background === "off" && !design.sound && design.behind.length === 0 && design.badges.length === 0 &&
  design.rules.length === 0 && design.versions.length === 0 && !design.badgeColor && !design.barColor;

/** True when something on screen needs to know where the person is. */
export const needsPersonCutout = (design: DesignSettings) =>
  design.behind.length > 0 || design.background !== "off" || design.rules.some((rule) => (rule.style.depth ?? "front") !== "front");

/** Every font the rules ask for, so they can be loaded before drawing. */
export const ruleFonts = (design: DesignSettings) => design.rules.flatMap((rule) => {
  const font = isEnglishFontId(rule.style.font) ? rule.style.font : undefined;
  const sinhalaFont = isUnicodeSinhalaFontId(rule.style.sinhalaFont) ? rule.style.sinhalaFont : undefined;
  return font || sinhalaFont ? [{ font, sinhalaFont }] : [];
});

/** True when captions have text and timing, which is what the style tools need. Worked out fresh, so it cannot go stale. */
export const captionsReady = (cues: readonly Readonly<{ text: string; startMs: number; endMs: number }>[]) =>
  cues.some((cue) => cue.text.trim() !== "" && cue.endMs > cue.startMs);

/** True when captions are drawn by the design renderer instead of the usual one. */
export const restylesCaptions = (design: DesignSettings) => design.layout !== "standard" || design.look !== "none" || design.motion !== "none";

export type Combo = Readonly<{ layout: Layout; look: Look; motion: Motion }>;

/** Combinations that were tried together. Anything else is still allowed, just not offered by name. */
export const TEMPLATES: readonly (Combo & Readonly<{ id: string; label: string }>)[] = [
  { id: "gold-hook", label: "Gold hook", layout: "two-level", look: "gold-3d", motion: "pop" },
  { id: "brand", label: "Cosmetics.lk", layout: "two-level", look: "brand", motion: "slide-up" },
  { id: "flash-sale", label: "Flash sale", layout: "one-word", look: "gold-3d", motion: "punch" },
  { id: "neon-night", label: "Neon night", layout: "two-level", look: "neon", motion: "pop" },
  { id: "marker", label: "Marker", layout: "stacked-left", look: "marker", motion: "slide-up" },
  { id: "clean-talk", label: "Clean talk", layout: "lower-bar", look: "clean", motion: "none" },
  { id: "fresh", label: "Fresh", layout: "two-level", look: "gradient", motion: "slide-up" },
  { id: "countdown", label: "Countdown", layout: "one-word", look: "marker", motion: "pop" },
  { id: "story", label: "Story", layout: "stacked-left", look: "clean", motion: "typewriter" },
  { id: "bold-brand", label: "Bold brand", layout: "one-word", look: "brand", motion: "punch" },
];

/** A combination that works: long sentences stay calm, one-word layouts stay loud. */
export function isGoodCombo(combo: Combo): boolean {
  if (combo.layout === "standard" || combo.look === "none") return false;
  if (combo.layout === "one-word" && (combo.motion === "typewriter" || combo.motion === "none")) return false;
  if (combo.layout === "lower-bar" && (combo.motion === "punch" || combo.look === "marker" || combo.look === "gold-3d")) return false;
  return true;
}

export const GOOD_COMBOS: readonly Combo[] = LAYOUTS.flatMap((layout) => LOOKS.flatMap((look) => MOTIONS.map((motion) => ({ layout, look, motion }))))
  .filter(isGoodCombo);

/** "Surprise me": another good combination, changing at least the layout or the look. */
export function surpriseCombo(current: Combo, random: () => number = Math.random): Combo {
  const others = GOOD_COMBOS.filter((combo) => combo.layout !== current.layout || combo.look !== current.look);
  return others[Math.min(others.length - 1, Math.floor(random() * others.length))];
}

const tokens = (text: string) => text.trim().split(/\s+/u).filter(Boolean);

/** The word to make big when Gemini has not picked one: a number or price first, else the longest. */
export function fallbackKeyWord(text: string): number {
  const words = tokens(text);
  const number = words.findIndex((word) => /\d/u.test(word));
  if (number >= 0) return number;
  let best = 0;
  words.forEach((word, index) => { if ([...word].length > [...words[best]].length) best = index; });
  return best;
}

const OFFER_PATTERNS: ReadonlyArray<Readonly<{ test: RegExp; text: (match: RegExpMatchArray) => string }>> = [
  { test: /(\d{1,2})\s*%/u, text: (m) => `${m[1]}% OFF` },
  { test: /(?:rs\.?|lkr|රු\.?)\s*([\d,]{3,})/iu, text: (m) => `Rs. ${m[1]}` },
  { test: /(free\s+delivery|delivery\s+free|නොමිලේ)/iu, text: () => "Free delivery" },
  { test: /\b(koko)\b/iu, text: () => "Pay with Koko" },
  { test: /(mint\s*pay)/iu, text: () => "MintPay" },
  { test: /(island\s*wide|දිවයින පුරා)/iu, text: () => "Islandwide delivery" },
];

/** Offers mentioned in the captions, for the person to check and confirm. Nothing is shown until they add it. */
export function suggestBadges(cues: readonly Readonly<{ id: string; text: string; startMs: number; endMs: number }>[]): Badge[] {
  const found = new Map<string, Badge>();
  for (const cue of cues) {
    for (const pattern of OFFER_PATTERNS) {
      const match = cue.text.match(pattern.test);
      if (!match) continue;
      const text = pattern.text(match);
      if (!found.has(text)) found.set(text, { id: `badge-${cue.id}-${found.size}`, text, startMs: cue.startMs, endMs: cue.endMs, corner: "top-right" });
    }
  }
  return [...found.values()];
}
