/**
 * Caption instructions: "these words, behind the person, dropping in from the top, in red".
 * A rule is plain data that a prompt writes and a person can edit. Rules live in
 * `smartStyle.design`, and the renderer reads them for preview and export alike.
 */

export const DEPTHS = ["front", "middle", "behind", "behind-to-front"] as const;
export const ENTRANCES = ["none", "fade", "top", "bottom", "left", "right", "zoom", "spin"] as const;
export const EASES = ["smooth", "bounce", "linear"] as const;
export const LOOPS = ["none", "pulse", "float", "shake", "wiggle", "blink", "glow"] as const;
/** Drawn in code, so preview and export match. A prompt can only combine these. */
export const EFFECTS = ["sparkles", "confetti", "hearts", "stars", "fire", "shine", "rays", "bubbles", "snow"] as const;
export const EFFECT_AREAS = ["text", "screen"] as const;
export const KEY_ANCHORS = ["start", "end"] as const;

export type Depth = typeof DEPTHS[number];
export type Entrance = typeof ENTRANCES[number];
export type Ease = typeof EASES[number];
export type Loop = typeof LOOPS[number];
export type Effect = typeof EFFECTS[number];
export type EffectArea = typeof EFFECT_AREAS[number];
export type KeyAnchor = typeof KEY_ANCHORS[number];

export const DEPTH_LABELS: Readonly<Record<Depth, string>> = { front: "In front", middle: "Behind the presenter only", behind: "Behind the person", "behind-to-front": "Behind, then to the front" };
export const ENTRANCE_LABELS: Readonly<Record<Entrance, string>> = {
  none: "No animation", fade: "Fade", top: "From the top", bottom: "From the bottom", left: "From the left", right: "From the right", zoom: "Zoom", spin: "Spin",
};
export const EASE_LABELS: Readonly<Record<Ease, string>> = { smooth: "Smooth", bounce: "Bounce", linear: "Steady" };
export const EXIT_LABELS: Readonly<Record<Entrance, string>> = {
  none: "No animation", fade: "Fade out", top: "Up and out", bottom: "Down and out", left: "Out to the left", right: "Out to the right", zoom: "Shrink away", spin: "Spin away",
};
export const LOOP_LABELS: Readonly<Record<Loop, string>> = { none: "None", pulse: "Pulse", float: "Float", shake: "Shake", wiggle: "Wiggle", blink: "Blink", glow: "Glow" };
export const EFFECT_LABELS: Readonly<Record<Effect, string>> = {
  sparkles: "Sparkles", confetti: "Confetti", hearts: "Hearts", stars: "Star burst", fire: "Fire", shine: "Shine", rays: "Light rays", bubbles: "Bubbles", snow: "Snow",
};
export const EFFECT_AREA_LABELS: Readonly<Record<EffectArea, string>> = { text: "Around the words", screen: "Whole screen" };

/**
 * One step of a keyframe animation. `at` is seconds after the words appear, or before they go
 * when `from` is "end". What a step leaves out keeps its value from the step before.
 */
export type Key = Readonly<{ id: string; at: number; from?: KeyAnchor; x?: number; y?: number; size?: number; rotation?: number; opacity?: number; color?: string; ease?: Ease }>;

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
  opacity?: number;
  exit?: Entrance;
  exitDuration?: number;
  loop?: Loop;
  loopSpeed?: number;
  effects?: readonly Effect[];
  effectColor?: string;
  effectArea?: EffectArea;
  keys?: readonly Key[];
}>;

export type RuleTarget =
  | Readonly<{ kind: "all" }>
  /** Words `from` to `to` (inclusive) of one caption. `text` guards against the caption being edited. */
  | Readonly<{ kind: "words"; cueId: string; from: number; to: number; text: string; atMs?: number }>;

export type Rule = Readonly<{ id: string; target: RuleTarget; style: RuleStyle }>;

export const SCENE_LIMITS = { maxRules: 60, maxVersions: 15, maxWordsPerRule: 40, maxLabel: 120, maxKeys: 12, maxEffects: 4 } as const;
export const RANGES = {
  x: [0.05, 0.95], y: [0.05, 0.95], size: [0.4, 4], rotation: [-45, 45], duration: [0.1, 2], outlineWidth: [0, 0.3],
  opacity: [0.1, 1], exitDuration: [0.1, 2], loopSpeed: [0.25, 4],
} as const;

/** What the colour pickers show before a colour has been chosen. */
export const PICKER_DEFAULTS = { color: "#ffffff", color2: "#ff9a1f", outlineColor: "#111111", boxColor: "#c08457", glowColor: "#ff3df0", depthColor: "#7a3f10", effectColor: "#fff3a8" } as const;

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
  put("exit", oneOf(ENTRANCES, s.exit));
  put("loop", oneOf(LOOPS, s.loop));
  put("effectArea", oneOf(EFFECT_AREAS, s.effectArea));
  if (typeof s.effectColor === "string" && HEX.test(s.effectColor)) out.effectColor = s.effectColor.toLowerCase();
  if (Array.isArray(s.effects)) {
    const effects = [...new Set(s.effects.filter((item): item is Effect => EFFECTS.includes(item as Effect)))].slice(0, SCENE_LIMITS.maxEffects);
    if (effects.length) out.effects = effects;
  }
  if (Array.isArray(s.keys)) {
    const keys = s.keys.flatMap((entry, index): Key[] => {
      const k = entry as Record<string, unknown> | null;
      if (!k || typeof k.at !== "number" || !Number.isFinite(k.at)) return [];
      const key: Record<string, unknown> = { id: typeof k.id === "string" && k.id ? k.id.slice(0, 40) : `k${index}`, at: Math.min(60, Math.max(0, k.at)) };
      if (k.from === "end") key.from = "end";
      for (const field of ["x", "y", "size", "rotation", "opacity"] as const) {
        const value = k[field];
        const [min, max] = RANGES[field];
        if (typeof value === "number" && Number.isFinite(value)) key[field] = Math.min(max, Math.max(min, value));
      }
      if (typeof k.color === "string" && HEX.test(k.color)) key.color = k.color.toLowerCase();
      const ease = oneOf(EASES, k.ease);
      if (ease) key.ease = ease;
      return Object.keys(key).length > 2 ? [key as Key] : [];
    }).slice(0, SCENE_LIMITS.maxKeys);
    if (keys.length) out.keys = keys;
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
  const atMs = target.atMs ?? own?.startMs;
  if (atMs === undefined || wanted.length === 0) return null;
  const spoken = captions.slice().sort((a, b) => a.startMs - b.startMs)
    .flatMap((caption) => tokens(caption.text).map((word, index) => ({ word, index, cueId: caption.cueId, startMs: caption.startMs })));
  let best: number | null = null;
  for (let i = 0; i + wanted.length <= spoken.length; i += 1) {
    const distance = Math.abs(spoken[i].startMs - atMs);
    if (distance > FOLLOW_MS || (best !== null && distance >= Math.abs(spoken[best].startMs - atMs))) continue;
    if (wanted.every((word, j) => spoken[i + j].word === word)) best = i;
  }
  let length = wanted.length;
  if (best === null) {
    // Retyped words ("50% off" became "60% off"): the closest similar words nearby, if any are close enough.
    const close = closestWords(target.text, spoken, own?.cueId, atMs);
    if (!close) return null;
    best = close.start;
    length = close.length;
  }
  const spans: Located[] = [];
  for (const word of spoken.slice(best, best + length)) {
    const last = spans.at(-1);
    if (last && last.cueId === word.cueId) spans[spans.length - 1] = { ...last, to: word.index };
    else spans.push({ cueId: word.cueId, from: word.index, to: word.index });
  }
  return spans;
}

const plainText = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}%]+/gu, "");

/** 1 for the same text, 0 for nothing in common: edit distance over the longer length. */
export function similarity(a: string, b: string): number {
  const x = [...plainText(a)];
  const y = [...plainText(b)];
  if (x.length === 0 || y.length === 0) return 0;
  let row = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= y.length; j += 1) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    row = next;
  }
  return 1 - row[y.length] / Math.max(x.length, y.length);
}

/** How alike retyped words must be to keep their instruction. Short words must match exactly. */
export const RETYPED_MATCH = 0.6;
const MIN_FUZZY_CHARS = 4;

function closestWords(text: string, spoken: readonly Readonly<{ word: string; cueId: string; startMs: number }>[], ownCueId: string | undefined, atMs: number) {
  const count = tokens(text).length;
  if ([...plainText(text)].length < MIN_FUZZY_CHARS) return null;
  let best: { start: number; length: number; score: number; distance: number } | null = null;
  for (let start = 0; start < spoken.length; start += 1) {
    const own = spoken[start].cueId === ownCueId;
    const distance = Math.abs(spoken[start].startMs - atMs);
    if (!own && distance > FOLLOW_MS) continue;
    for (let length = Math.max(1, count - 1); length <= count + 1 && start + length <= spoken.length; length += 1) {
      const score = similarity(text, spoken.slice(start, start + length).map((item) => item.word).join(" "));
      if (score < RETYPED_MATCH) continue;
      if (!best || score > best.score + 1e-9 || (Math.abs(score - best.score) < 1e-9 && distance < best.distance)) best = { start, length, score, distance };
    }
  }
  return best;
}

/** False when the caption was edited after the rule was written, so the rule no longer fits it. */
export function ruleFits(rule: Rule, text: string): boolean {
  if (rule.target.kind === "all") return true;
  const words = tokens(text);
  return words.slice(rule.target.from, rule.target.to + 1).join(" ") === rule.target.text;
}
