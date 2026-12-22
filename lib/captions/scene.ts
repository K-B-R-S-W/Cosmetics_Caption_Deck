/**
 * Caption instructions: "these words, behind the person, dropping in from the top, in red".
 * A rule is plain data that a prompt writes and a person can edit. Rules live in
 * `smartStyle.design`, and the renderer reads them for preview and export alike.
 */

export const DEPTHS = ["front", "behind", "behind-to-front"] as const;
export const ENTRANCES = ["none", "fade", "top", "bottom", "left", "right", "zoom", "spin"] as const;
export const EASES = ["smooth", "bounce", "linear"] as const;

export type Depth = typeof DEPTHS[number];
export type Entrance = typeof ENTRANCES[number];
export type Ease = typeof EASES[number];

export const DEPTH_LABELS: Readonly<Record<Depth, string>> = { front: "In front", behind: "Behind the person", "behind-to-front": "Behind, then to the front" };
export const ENTRANCE_LABELS: Readonly<Record<Entrance, string>> = {
  none: "No animation", fade: "Fade", top: "From the top", bottom: "From the bottom", left: "From the left", right: "From the right", zoom: "Zoom", spin: "Spin",
};
export const EASE_LABELS: Readonly<Record<Ease, string>> = { smooth: "Smooth", bounce: "Bounce", linear: "Steady" };

/** Every field is optional: what is not set is inherited from the caption's style and look. */
export type RuleStyle = Readonly<{
  depth?: Depth;
  /** Centre of the text, 0 to 1 of the frame. */
  x?: number;
  y?: number;
  /** Times the usual size. */
  size?: number;
  rotation?: number;
  from?: Entrance;
  /** Seconds the entrance takes. */
  duration?: number;
  ease?: Ease;
  color?: string;
  /** A second colour makes a top-to-bottom gradient. */
  color2?: string;
  outlineColor?: string;
  /** Share of the font size. */
  outlineWidth?: number;
  boxColor?: string | "none";
  glowColor?: string | "none";
  depthColor?: string | "none";
  font?: string;
  sinhalaFont?: string;
}>;

export type RuleTarget =
  | Readonly<{ kind: "all" }>
  /** Words `from` to `to` (inclusive) of one caption. `text` guards against the caption being edited. */
  | Readonly<{ kind: "words"; cueId: string; from: number; to: number; text: string; atMs?: number }>;

export type Rule = Readonly<{ id: string; target: RuleTarget; style: RuleStyle }>;

export const SCENE_LIMITS = { maxRules: 60, maxVersions: 15, maxWordsPerRule: 40, maxLabel: 120 } as const;
export const RANGES = {
  x: [0.05, 0.95], y: [0.05, 0.95], size: [0.4, 4], rotation: [-45, 45], duration: [0.1, 2], outlineWidth: [0, 0.3],
} as const;

/** What the colour pickers show before a colour has been chosen. */
export const PICKER_DEFAULTS = { color: "#ffffff", color2: "#ff9a1f", outlineColor: "#111111", boxColor: "#c08457", glowColor: "#ff3df0", depthColor: "#7a3f10" } as const;

const HEX = /^#[0-9a-f]{6}$/iu;
const tokens = (text: string) => text.trim().split(/\s+/u).filter(Boolean);
export const wordsOf = tokens;

const oneOf = <T extends string>(options: readonly T[], value: unknown): T | undefined => options.find((option) => option === value);

/** Keeps only the fields that are present and valid; numbers are clamped into range. */
export function resolveRuleStyle(raw: unknown): RuleStyle {
  if (!raw || typeof raw !== "object") return {};
  const s = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const put = (key: string, value: unknown) => { if (value !== undefined) out[key] = value; };
  put("depth", oneOf(DEPTHS, s.depth));
  put("from", oneOf(ENTRANCES, s.from));
  put("ease", oneOf(EASES, s.ease));
  for (const [key, [min, max]] of Object.entries(RANGES)) {
    const value = s[key];
    if (typeof value === "number" && Number.isFinite(value)) out[key] = Math.min(max, Math.max(min, value));
  }
  for (const key of ["color", "color2", "outlineColor"] as const) if (typeof s[key] === "string" && HEX.test(s[key] as string)) out[key] = (s[key] as string).toLowerCase();
  for (const key of ["boxColor", "glowColor", "depthColor"] as const) {
    const value = s[key];
    if (value === "none") out[key] = "none";
    else if (typeof value === "string" && HEX.test(value)) out[key] = value.toLowerCase();
  }
  for (const key of ["font", "sinhalaFont"] as const) if (typeof s[key] === "string" && /^[a-z0-9][a-z0-9:_-]{0,80}$/iu.test(s[key] as string)) out[key] = s[key];
  return out as RuleStyle;
}

export function resolveRules(raw: unknown): Rule[] {
  const seen = new Set<string>();
  return (Array.isArray(raw) ? raw : []).flatMap((entry): Rule[] => {
    const item = entry as Record<string, unknown> | null;
    if (!item || typeof item.id !== "string" || !item.id || seen.has(item.id)) return [];
    const target = item.target as Record<string, unknown> | null | undefined;
    let resolved: RuleTarget;
    if (target?.kind === "all") resolved = { kind: "all" };
    else if (target?.kind === "words" && typeof target.cueId === "string" && typeof target.text === "string" &&
      Number.isInteger(target.from) && Number.isInteger(target.to) && (target.from as number) >= 0 && (target.to as number) >= (target.from as number) &&
      (target.to as number) - (target.from as number) < SCENE_LIMITS.maxWordsPerRule) {
      const atMs = typeof target.atMs === "number" && Number.isFinite(target.atMs) && target.atMs >= 0 ? { atMs: target.atMs } : {};
      resolved = { kind: "words", cueId: target.cueId, from: target.from as number, to: target.to as number, text: target.text.slice(0, 500), ...atMs };
    } else return [];
    seen.add(item.id);
    return [{ id: item.id, target: resolved, style: resolveRuleStyle(item.style) }];
  }).slice(0, SCENE_LIMITS.maxRules);
}

/** How far a caption may have moved for a rule to still follow its words into it. */
const FOLLOW_MS = 8_000;

export type Located = Readonly<{ cueId: string; from: number; to: number }>;

/**
 * Where a word rule applies now, one entry per caption it touches. Its own caption first; when
 * captions were split or joined and rebuilt, the nearest place saying the same words, even if
 * they now fall in neighbouring captions.
 */
export function locateRule(rule: Rule, captions: readonly Readonly<{ cueId: string; text: string; startMs: number }>[]): readonly Located[] | null {
  const target = rule.target;
  if (target.kind !== "words") return null;
  const own = captions.find((caption) => caption.cueId === target.cueId);
  if (own && ruleFits(rule, own.text)) return [{ cueId: own.cueId, from: target.from, to: target.to }];
  const wanted = tokens(target.text);
  if (target.atMs === undefined || wanted.length === 0) return null;
  const spoken = captions.slice().sort((a, b) => a.startMs - b.startMs)
    .flatMap((caption) => tokens(caption.text).map((word, index) => ({ word, index, cueId: caption.cueId, startMs: caption.startMs })));
  let best: number | null = null;
  for (let i = 0; i + wanted.length <= spoken.length; i += 1) {
    const distance = Math.abs(spoken[i].startMs - target.atMs);
    if (distance > FOLLOW_MS || (best !== null && distance >= Math.abs(spoken[best].startMs - target.atMs))) continue;
    if (wanted.every((word, j) => spoken[i + j].word === word)) best = i;
  }
  if (best === null) return null;
  const spans: Located[] = [];
  for (const word of spoken.slice(best, best + wanted.length)) {
    const last = spans.at(-1);
    if (last && last.cueId === word.cueId) spans[spans.length - 1] = { ...last, to: word.index };
    else spans.push({ cueId: word.cueId, from: word.index, to: word.index });
  }
  return spans;
}

/** False when the caption was edited after the rule was written, so the rule no longer fits it. */
export function ruleFits(rule: Rule, text: string): boolean {
  if (rule.target.kind === "all") return true;
  const words = tokens(text);
  return words.slice(rule.target.from, rule.target.to + 1).join(" ") === rule.target.text;
}
