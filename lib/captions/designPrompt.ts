/**
 * What a prompt may change, and how its answer is checked. The model never writes code or draws:
 * it names captions, words and values, and everything it says is checked here before use.
 */
import { BACKGROUNDS, LAYOUTS, LOOKS, MOTIONS, type Snapshot } from "./design";
import { SCENE_LIMITS, locateRule, resolveRuleStyle, resolveRules, wordsOf, type Rule, type RuleStyle, type RuleTarget } from "./scene";

export const MAX_PROMPT_CHARS = 600;

export type PromptCue = Readonly<{ id: string; text: string; startMs: number; endMs: number }>;

export type PromptPlan = Readonly<{
  /** A short name for this option, when there are several. */
  name?: string;
  /** A whole new design: the current instructions are cleared before this one is applied. */
  fresh?: boolean;
  set: readonly Readonly<{ id: string; target: RuleTarget; style: RuleStyle }>[];
  remove: readonly string[];
  /** Template parts and extras the request asked to change. */
  settings: Partial<Omit<Snapshot, "rules">>;
  /** What was asked for and cannot be done, in the model's words. */
  cannotDo: string;
}>;

// A percent sign is part of the word: "50" must not match "50%".
const plain = (word: string) => word.toLowerCase().replace(/^(?:(?!%)[\p{P}\p{S}])+|(?:(?!%)\p{P})+$/gu, "");

/** Where `phrase` sits in a caption, as word positions. Punctuation and capitals are ignored. */
export function findWords(text: string, phrase: string): Readonly<{ from: number; to: number; text: string }> | null {
  const words = wordsOf(text);
  const wanted = wordsOf(phrase).map(plain);
  if (wanted.length === 0 || wanted.length > SCENE_LIMITS.maxWordsPerRule) return null;
  for (let from = 0; from + wanted.length <= words.length; from += 1) {
    if (wanted.every((word, i) => plain(words[from + i]) === word)) {
      const to = from + wanted.length - 1;
      return { from, to, text: words.slice(from, to + 1).join(" ") };
    }
  }
  return null;
}

/** Words that begin in caption `at` and may run on into the next ones. */
function findFrom(cues: readonly PromptCue[], at: number, phrase: string) {
  const cue = cues[at];
  if (!cue) return null;
  const found = findWords(cue.text, phrase);
  if (found) return found;
  const own = wordsOf(cue.text).length;
  const across = findWords([cue, cues[at + 1], cues[at + 2]].map((item) => item?.text ?? "").join(" "), phrase);
  return across && across.from < own ? across : null;
}

export function validatePlan(raw: unknown, cues: readonly PromptCue[], current: readonly Rule[]): PromptPlan | null {
  if (!raw || typeof raw !== "object") return null;
  const answer = raw as Record<string, unknown>;
  const set: Array<PromptPlan["set"][number]> = [];
  const remove: string[] = [];
  const missed: string[] = [];
  // A new design starts from nothing, so old sizes and places cannot leak into it.
  const fresh = answer.fresh === true;
  if (fresh) current = [];
  const ids = new Set(current.map((rule) => rule.id));
  for (const [index, entry] of (Array.isArray(answer.changes) ? answer.changes.slice(0, SCENE_LIMITS.maxRules) : []).entries()) {
    const change = entry as Record<string, unknown> | null;
    if (!change) continue;
    const id = typeof change.id === "string" ? change.id.slice(0, 40) : "";
    if (change.op === "remove") {
      if (ids.has(id)) remove.push(id);
      continue;
    }
    const existing = current.find((rule) => rule.id === id);
    let target: RuleTarget | undefined;
    if (change.scope === "all") target = { kind: "all" };
    else if (change.scope === "words") {
      const cue = typeof change.caption === "number" ? cues[change.caption - 1] : undefined;
      const found = cue && findFrom(cues, (change.caption as number) - 1, typeof change.words === "string" && change.words.trim() ? change.words : cue.text);
      if (cue && found) target = { kind: "words", cueId: cue.id, atMs: cue.startMs, ...found };
      else {
        missed.push(typeof change.words === "string" ? change.words.slice(0, 40) : "a caption");
        continue;
      }
    } else target = existing?.target;
    if (!target) continue;
    const style = resolveRuleStyle(change);
    // One rule for all captions, and one for any exact set of words.
    const same = current.find((rule) => rule.target.kind === target.kind &&
      (rule.target.kind === "all" || (target.kind === "words" && rule.target.cueId === target.cueId && rule.target.from === target.from && rule.target.to === target.to)));
    const ruleId = existing?.id ?? same?.id ?? (target.kind === "all" ? "all" : `r${Date.now().toString(36)}-${index}`);
    const earlier = set.find((item) => item.id === ruleId);
    if (earlier) set[set.indexOf(earlier)] = { id: ruleId, target, style: { ...earlier.style, ...style } };
    else set.push({ id: ruleId, target, style });
  }
  const settings: Record<string, unknown> = {};
  const pick = (key: string, options: readonly string[]) => { if (options.includes(answer[key] as string)) settings[key] = answer[key]; };
  pick("layout", LAYOUTS);
  pick("look", LOOKS);
  pick("motion", MOTIONS);
  pick("background", BACKGROUNDS);
  for (const key of ["zoom", "progress", "sound"]) if (typeof answer[key] === "boolean") settings[key] = answer[key];
  const said = typeof answer.cannotDo === "string" ? answer.cannotDo.trim().slice(0, 300) : "";
  const cannotDo = [said, missed.length ? `Could not find these words in the captions: ${missed.join(", ")}.` : ""].filter(Boolean).join(" ");
  if (set.length === 0 && remove.length === 0 && Object.keys(settings).length === 0 && !cannotDo && !fresh) return null;
  const name = typeof answer.name === "string" ? answer.name.trim().slice(0, 40) : "";
  return { ...(name ? { name } : {}), ...(fresh ? { fresh } : {}), set, remove, settings: settings as PromptPlan["settings"], cannotDo };
}

export const MAX_OPTIONS = 3;

/**
 * Up to three options to choose from. An answer with one plain "changes" list is one option.
 * What cannot be done may be said once for all options.
 */
export function validatePlans(raw: unknown, cues: readonly PromptCue[], current: readonly Rule[]): PromptPlan[] {
  if (!raw || typeof raw !== "object") return [];
  const answer = raw as Record<string, unknown>;
  const shared = typeof answer.cannotDo === "string" ? answer.cannotDo : "";
  const entries = Array.isArray(answer.options) ? answer.options.slice(0, MAX_OPTIONS) : [answer];
  const plans = entries.flatMap((entry) => {
    const option = entry && typeof entry === "object" ? entry as Record<string, unknown> : null;
    if (!option) return [];
    const plan = validatePlan({ ...option, cannotDo: [shared, typeof option.cannotDo === "string" && option !== answer ? option.cannotDo : ""].filter(Boolean).join(" ") }, cues, current);
    return plan ? [plan] : [];
  });
  // Two options that change exactly the same things are one.
  return plans.filter((plan, index) => plans.findIndex((other) => JSON.stringify({ ...other, name: "" }) === JSON.stringify({ ...plan, name: "" })) === index);
}

/** The design's rules after a plan: only what the plan names is touched. */
export function applyPlanRules(current: readonly Rule[], plan: PromptPlan): Rule[] {
  const rules = plan.fresh ? [] : current.filter((rule) => !plan.remove.includes(rule.id));
  for (const change of plan.set) {
    const at = rules.findIndex((rule) => rule.id === change.id);
    if (at < 0) rules.push(change);
    else rules[at] = { id: change.id, target: change.target, style: { ...rules[at].style, ...change.style } };
  }
  return resolveRules(rules);
}

const located = (cues: readonly PromptCue[]) => cues.map((cue) => ({ cueId: cue.id, text: cue.text, startMs: cue.startMs }));

/** Rules whose words are no longer in the captions. */
export const staleRules = (rules: readonly Rule[], cues: readonly PromptCue[]) => {
  const known = located(cues);
  return rules.filter((rule) => rule.target.kind === "words" && !locateRule(rule, known));
};
