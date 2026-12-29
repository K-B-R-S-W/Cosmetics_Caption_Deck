/** Works out, for preview and export alike, which words a rule takes out of the normal captions. */
import type { Step } from "../captions/depth";
import { locateRule, wordsOf, type Rule, type RuleStyle } from "../captions/scene";
import type { RenderCaption } from "./canvasRenderer";

export type Piece = Readonly<{ key: string; ruleId: string; caption: RenderCaption; style: RuleStyle; start: number; end: number }>;

/** A copy of a caption holding only the chosen words, with their timings and highlights. */
export function sliceCaption(caption: RenderCaption, keep: readonly number[]): RenderCaption {
  const all = wordsOf(caption.t);
  const pick = <T,>(list: readonly T[] | undefined) => (list && list.length === all.length ? keep.map((index) => list[index]) : undefined);
  const scales = pick(caption.emphasis?.scales);
  const colors = pick(caption.emphasis?.colors);
  const key = caption.keyWord === undefined ? -1 : keep.indexOf(caption.keyWord);
  return {
    ...caption,
    t: keep.map((index) => all[index]).join(" "),
    words: pick(caption.words),
    emphasis: scales && colors ? { scales, colors } : undefined,
    keyWord: key >= 0 ? key : undefined,
  };
}

/** When word `index` of a caption is said, from its word timings or spread evenly. */
export function wordStart(caption: Pick<RenderCaption, "t" | "s" | "e" | "words">, index: number): number {
  const count = wordsOf(caption.t).length;
  const timed = caption.words && caption.words.length === count ? caption.words[index]?.start : undefined;
  return timed ?? caption.s + (index / Math.max(1, count)) * (caption.e - caption.s);
}

/** A lifted word with no position of its own sits above the usual captions. */
const LIFTED_Y = 0.45;
const BEHIND_Y = 0.12;

/**
 * Lifted words inherit the look of the rule for all captions, but never its position: they
 * would land on top of the caption they were taken from.
 */
function liftedStyle(all: RuleStyle | undefined, own: RuleStyle, head: number | undefined): RuleStyle {
  const inherited: Record<string, unknown> = { ...all };
  delete inherited.x;
  delete inherited.y;
  delete inherited.keys;
  const style: RuleStyle = { ...(inherited as RuleStyle), ...own };
  return { ...style, y: style.y ?? ((style.depth === "behind" || style.depth === "middle") && !all ? head ?? BEHIND_Y : LIFTED_Y) };
}

/** Behind the person with no height of its own: just above the head measured for that caption. */
const withDefaults = (style: RuleStyle, head: number | undefined): RuleStyle => {
  const y = style.y ?? (style.depth && style.depth !== "front" ? head ?? BEHIND_Y : undefined);
  return y === undefined ? style : { ...style, y };
};

/** Words from neighbouring captions shown together, from the first one said to the end of the last. */
function joined(parts: readonly RenderCaption[]): RenderCaption {
  if (parts.length === 1) return parts[0];
  const timed = parts.every((part) => part.words);
  return {
    ...parts[0],
    t: parts.map((part) => part.t).join(" "),
    e: parts[parts.length - 1].e,
    words: timed ? parts.flatMap((part) => part.words!) : undefined,
    emphasis: undefined,
    keyWord: undefined,
  };
}

/** `base` is drawn the usual way; `pieces` are drawn by their rules. */
export function splitScene(rules: readonly Rule[], captions: readonly RenderCaption[], heads: Readonly<Record<string, number>> = {}): Readonly<{ base: RenderCaption[]; pieces: Piece[] }> {
  const all = rules.find((rule) => rule.target.kind === "all");
  const base: RenderCaption[] = [];
  const pieces: Piece[] = [];
  const known = captions.flatMap((caption) => caption.cueId ? [{ cueId: caption.cueId, text: caption.t, startMs: caption.s * 1000 }] : []);
  const taken = new Map<string, Set<number>>();
  for (const rule of rules) {
    const parts: RenderCaption[] = [];
    let start = 0;
    let firstCue: string | undefined;
    for (const span of locateRule(rule, known) ?? []) {
      const caption = captions.find((item) => item.cueId === span.cueId);
      if (!caption) continue;
      const used = taken.get(span.cueId) ?? new Set<number>();
      taken.set(span.cueId, used);
      const indices: number[] = [];
      for (let i = span.from; i <= span.to && i < wordsOf(caption.t).length; i += 1) if (!used.has(i)) indices.push(i);
      if (indices.length === 0) continue;
      indices.forEach((i) => used.add(i));
      if (parts.length === 0) { start = wordStart(caption, indices[0]); firstCue = span.cueId; }
      parts.push(sliceCaption(caption, indices));
    }
    if (parts.length === 0) continue;
    const caption = joined(parts);
    pieces.push({ key: `${rule.id}:${caption.cueId}`, ruleId: rule.id, caption, style: liftedStyle(all?.style, rule.style, firstCue ? heads[firstCue] : undefined), start, end: caption.e });
  }
  for (const caption of captions) {
    const used = (caption.cueId && taken.get(caption.cueId)) || new Set<number>();
    const rest = wordsOf(caption.t).map((_, i) => i).filter((i) => !used.has(i));
    if (rest.length === 0) continue;
    const remaining = used.size === 0 ? caption : sliceCaption(caption, rest);
    if (all) pieces.push({ key: `all:${caption.cueId}`, ruleId: all.id, caption: remaining, style: withDefaults(all.style, caption.cueId ? heads[caption.cueId] : undefined), start: caption.s, end: caption.e });
    else base.push(remaining);
  }
  return { base, pieces };
}

export const activePieces = (pieces: readonly Piece[], time: number) => pieces.filter((piece) => time >= piece.start && time < piece.end);

/** Which side of the person a piece is on now. "Behind then to the front" swaps part way through its entrance. */
export function pieceDepth(piece: Piece, time: number, settled: boolean, depths?: Readonly<Record<string, Step>>): Step {
  // A caption moved by hand stays where it was put.
  const chosen = piece.caption.cueId ? depths?.[piece.caption.cueId] : undefined;
  if (chosen) return chosen;
  const depth = piece.style.depth ?? "front";
  if (depth !== "behind-to-front") return depth;
  if (settled) return "front";
  // Stays behind through the drop, then comes forward.
  return time - piece.start < (piece.style.duration ?? 0.6) ? "behind" : "front";
}
