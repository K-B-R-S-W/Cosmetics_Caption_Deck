/**
 * Smart Styles. Gemini suggests which words and lines matter; a style pack decides how they look.
 * Everything here is plain data stored in the v18 container `smartStyle`, and pure functions of it,
 * so the preview and the exported video draw the same thing and every change can be undone.
 */

import { DEFAULT_DESIGN, isDefaultDesign, resolveDesign, type DesignSettings } from "./design";

export const SMART_LEVELS = ["few", "some", "many"] as const;
export const SMART_PACKS = ["pop", "bold", "gentle"] as const;
export type SmartLevel = typeof SMART_LEVELS[number];
export type SmartPack = typeof SMART_PACKS[number];

export const SMART_LEVEL_LABELS: Readonly<Record<SmartLevel, string>> = { few: "Few", some: "Some", many: "Many" };

export type SmartPackLook = Readonly<{ label: string; blurb: string; wordScale: number; lineScale: number; color: string }>;
export const SMART_PACK_LOOKS: Readonly<Record<SmartPack, SmartPackLook>> = {
  pop: { label: "Pop", blurb: "Bigger, in sunny yellow", wordScale: 1.3, lineScale: 1.08, color: "#FFD23F" },
  bold: { label: "Big and bold", blurb: "Much bigger, in copper", wordScale: 1.55, lineScale: 1.15, color: "#FF9F5A" },
  gentle: { label: "Gentle", blurb: "A little bigger, in soft blue", wordScale: 1.15, lineScale: 1.04, color: "#9FD8FF" },
};

/** What Gemini said about one caption. Scores are 0 to 1, higher means more important. */
export type SmartMark = Readonly<{
  cueId: string;
  /** Words by their position in the caption, with the word text so a later edit can be noticed. */
  words: readonly Readonly<{ i: number; w: string; score: number }>[];
  /** How much the whole line matters (0 when it does not). */
  line: number;
}>;

export type SmartStyleSettings = Readonly<{
  enabled: boolean;
  pack: SmartPack;
  level: SmartLevel;
  marks: readonly SmartMark[];
  /** Marks switched off by hand: "cueId:wordIndex" for a word, "cueId:L" for a line. */
  off: readonly string[];
  /** Layout, look and the other design add-ons. */
  design?: DesignSettings;
}>;

export const DEFAULT_SMART_STYLE: SmartStyleSettings = { enabled: false, pack: "pop", level: "some", marks: [], off: [] };

export const SMART_LIMITS = {
  maxMarkedCues: 1_000,
  maxWordsPerCue: 40,
  /** A word needs at least this score to show at each level. */
  wordThreshold: { few: 0.78, some: 0.58, many: 0.38 },
  /** And a line this much. */
  lineThreshold: { few: 0.9, some: 0.75, many: 0.55 },
  /** At most this many marked words in one caption. */
  perCue: { few: 1, some: 2, many: 4 },
} as const;

const num01 = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

/** Stored values may be missing, old or damaged, so everything is checked and clamped. */
export function resolveSmartStyle(raw: Readonly<Record<string, unknown>> | undefined): SmartStyleSettings {
  if (!raw) return DEFAULT_SMART_STYLE;
  const pack = SMART_PACKS.find((candidate) => candidate === raw.pack) ?? DEFAULT_SMART_STYLE.pack;
  const level = SMART_LEVELS.find((candidate) => candidate === raw.level) ?? DEFAULT_SMART_STYLE.level;
  const marks: SmartMark[] = [];
  for (const entry of Array.isArray(raw.marks) ? raw.marks.slice(0, SMART_LIMITS.maxMarkedCues) : []) {
    if (!entry || typeof entry !== "object") continue;
    const m = entry as Record<string, unknown>;
    if (typeof m.cueId !== "string" || m.cueId === "") continue;
    const words = (Array.isArray(m.words) ? m.words.slice(0, SMART_LIMITS.maxWordsPerCue) : []).flatMap((w) => {
      if (!w || typeof w !== "object") return [];
      const word = w as Record<string, unknown>;
      return Number.isInteger(word.i) && (word.i as number) >= 0 && typeof word.w === "string"
        ? [{ i: word.i as number, w: word.w.slice(0, 80), score: num01(word.score) }]
        : [];
    });
    marks.push({ cueId: m.cueId, words, line: num01(m.line) });
  }
  const off = (Array.isArray(raw.off) ? raw.off : []).filter((key): key is string => typeof key === "string").slice(0, 5_000);
  const design = resolveDesign(raw.design);
  return { enabled: raw.enabled === true, pack, level, marks, off, ...(isDefaultDesign(design) ? {} : { design }) };
}

/** Nothing switched on and nothing found: the container is left out of the project. */
export const isDefaultSmartStyle = (settings: SmartStyleSettings) =>
  !settings.enabled && settings.marks.length === 0 && isDefaultDesign(settings.design ?? DEFAULT_DESIGN);

const normalizeWord = (text: string) => text.toLowerCase().replace(/[\p{P}\p{S}]/gu, "");
const tokens = (text: string) => text.trim().split(/\s+/u).filter(Boolean);

/** The word at a position, but only if it is still the word Gemini saw. */
function stillThere(words: readonly string[], mark: { i: number; w: string }): boolean {
  return words[mark.i] !== undefined && normalizeWord(words[mark.i]) === normalizeWord(mark.w);
}

export type CueEmphasis = Readonly<{
  /** One size multiplier per word of the caption (1 = unchanged). */
  scales: readonly number[];
  /** One colour per word, or null to keep the usual colour. */
  colors: readonly (string | null)[];
}>;

/** The words of one caption that the current level and pack emphasise, or null when none. */
export function emphasisFor(settings: SmartStyleSettings, cueId: string, text: string): CueEmphasis | null {
  if (!settings.enabled) return null;
  const mark = settings.marks.find((entry) => entry.cueId === cueId);
  if (!mark) return null;
  const look = SMART_PACK_LOOKS[settings.pack];
  const words = tokens(text);
  if (words.length === 0) return null;
  const off = new Set(settings.off);
  const wordLimit = SMART_LIMITS.wordThreshold[settings.level];
  const chosen = mark.words
    .filter((word) => word.score >= wordLimit && !off.has(`${cueId}:${word.i}`) && stillThere(words, word))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, SMART_LIMITS.perCue[settings.level]);
  const keyLine = mark.line >= SMART_LIMITS.lineThreshold[settings.level] && !off.has(`${cueId}:L`);
  if (chosen.length === 0 && !keyLine) return null;
  const picked = new Set(chosen.map((word) => word.i));
  const lineScale = keyLine ? look.lineScale : 1;
  return {
    scales: words.map((_, index) => (picked.has(index) ? look.wordScale : 1) * lineScale),
    colors: words.map((_, index) => (picked.has(index) ? look.color : null)),
  };
}

/** The strongest word of a caption according to the marks, even when highlighting is off. */
export function keyWordFor(settings: SmartStyleSettings, cueId: string, text: string): number | null {
  const mark = settings.marks.find((entry) => entry.cueId === cueId);
  if (!mark) return null;
  const words = tokens(text);
  const best = mark.words
    .filter((word) => !settings.off.includes(`${cueId}:${word.i}`) && stillThere(words, word))
    .sort((a, b) => b.score - a.score || a.i - b.i)[0];
  return best ? best.i : null;
}

/** What a person sees in the list: every mark that is currently on screen, with its caption id. */
export type ActiveMark = Readonly<{ key: string; cueId: string; kind: "word" | "line"; text: string; score: number }>;
export function activeMarks(
  settings: SmartStyleSettings,
  cues: readonly Readonly<{ id: string; text: string }>[],
  includeOff = false,
): ActiveMark[] {
  const out: ActiveMark[] = [];
  const off = new Set(settings.off);
  for (const cue of cues) {
    const mark = settings.marks.find((entry) => entry.cueId === cue.id);
    if (!mark) continue;
    const words = tokens(cue.text);
    if (mark.line >= SMART_LIMITS.lineThreshold[settings.level] && (includeOff || !off.has(`${cue.id}:L`)))
      out.push({ key: `${cue.id}:L`, cueId: cue.id, kind: "line", text: cue.text, score: mark.line });
    const limit = SMART_LIMITS.wordThreshold[settings.level];
    const words2 = mark.words
      .filter((word) => word.score >= limit && stillThere(words, word) && (includeOff || !off.has(`${cue.id}:${word.i}`)))
      .sort((a, b) => b.score - a.score || a.i - b.i)
      .slice(0, SMART_LIMITS.perCue[settings.level])
      .sort((a, b) => a.i - b.i);
    for (const word of words2) out.push({ key: `${cue.id}:${word.i}`, cueId: cue.id, kind: "word", text: words[word.i], score: word.score });
  }
  return out;
}

/** Keeps marks only for captions that still exist, so deleted captions leave nothing behind. */
export function pruneMarks(settings: SmartStyleSettings, cueIds: ReadonlySet<string>): SmartStyleSettings {
  const marks = settings.marks.filter((mark) => cueIds.has(mark.cueId));
  const off = settings.off.filter((key) => cueIds.has(key.split(":")[0]));
  return marks.length === settings.marks.length && off.length === settings.off.length ? settings : { ...settings, marks, off };
}
