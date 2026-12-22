"use client";

import React, { useEffect, useRef, useState } from "react";
import css from "./SmartStylesPanel.module.css";
import { useDesign, type DesignProps } from "./DesignPanels";
import { Block, BlockStack } from "./Block";
import { BRAND, DEFAULT_DESIGN, HIGHLIGHT_MODES, HIGHLIGHT_MODE_LABELS, brandOf, restoreVersion, sameSnapshot, snapshotOf, withCheckpoint, type DesignSettings, type HighlightMode, type Version } from "@/lib/captions/design";
import { MAX_PROMPT_CHARS, applyPlanRules, findWords, type PromptPlan } from "@/lib/captions/designPrompt";
import {
  DEPTHS, DEPTH_LABELS, EASES, EASE_LABELS, EFFECTS, EFFECT_AREAS, EFFECT_AREA_LABELS, EFFECT_LABELS, ENTRANCES, ENTRANCE_LABELS,
  EXIT_LABELS, LOOPS, LOOP_LABELS, PICKER_DEFAULTS, RANGES, SCENE_LIMITS, locateRule,
  type Effect, type Key, type Rule, type RuleStyle,
} from "@/lib/captions/scene";
import { ENGLISH_FONT_INVENTORY, SINHALA_FONT_INVENTORY } from "@/lib/fonts/fontInventory";
import type { HeadProgress } from "./useHeadHeights";

type Cue = Readonly<{ id: string; text: string; startMs: number; endMs: number }>;
/** `basic` keeps to describing and going back; the instruction editor is for Advanced. */
export type SceneProps = DesignProps & Readonly<{ cues: readonly Cue[]; headProgress?: HeadProgress; basic?: boolean }>;

const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0")}`;

/** When a version was made: its id starts with the time it was saved. Null for ids without one. */
export function versionTime(id: string, now = new Date()): string | null {
  const stamp = /^v(\d{12,})/u.exec(id)?.[1];
  if (!stamp) return null;
  const at = new Date(Number(stamp));
  if (Number.isNaN(at.getTime())) return null;
  const time = at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return at.toDateString() === now.toDateString()
    ? time
    : `${at.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, ${time}`;
}

/** What an instruction changes, in a few words, so a long list can be told apart. */
export function ruleSummary(style: RuleStyle): string {
  const parts: string[] = [];
  if (style.depth) parts.push(DEPTH_LABELS[style.depth]);
  if (style.from) parts.push(ENTRANCE_LABELS[style.from]);
  if (style.size !== undefined && style.size > 1.05) parts.push("Bigger");
  if (style.size !== undefined && style.size < 0.95) parts.push("Smaller");
  if (style.color || style.color2) parts.push("Colour");
  if (style.font || style.sinhalaFont) parts.push("Font");
  if (style.boxColor && style.boxColor !== "none") parts.push("Box");
  if (style.glowColor && style.glowColor !== "none") parts.push("Glow");
  if (style.depthColor && style.depthColor !== "none") parts.push("3D");
  for (const effect of style.effects ?? []) parts.push(EFFECT_LABELS[effect]);
  if (style.rotation) parts.push("Tilted");
  if (style.x !== undefined || style.y !== undefined) parts.push("Moved");
  if (style.loop && style.loop !== "none") parts.push(LOOP_LABELS[style.loop]);
  if (style.keys?.length) parts.push(`${style.keys.length} ${style.keys.length === 1 ? "step" : "steps"}`);
  if (style.exit) parts.push(style.exit === "none" ? "Leaves at once" : EXIT_LABELS[style.exit]);
  if (parts.length === 0) return "No changes yet";
  return parts.length > 4 ? `${parts.slice(0, 4).join(" · ")} +${parts.length - 4}` : parts.join(" · ");
}

/** Versions shown before "Show all": the latest few. */
export const RECENT_VERSIONS = 5;

function AskBox(props: SceneProps) {
  const { design, set } = useDesign(props);
  const latest = useRef(design);
  useEffect(() => { latest.current = design; }, [design]);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // Several options: the first is applied, and the others can be tried in its place.
  const [choice, setChoice] = useState<Readonly<{ before: DesignSettings; plans: readonly PromptPlan[]; picked: number }> | null>(null);
  // A fresh design also starts the template and extras from plain, keeping only what it asks for.
  const resultOf = (before: DesignSettings, plan: PromptPlan) => ({ ...snapshotOf(plan.fresh ? DEFAULT_DESIGN : before), ...plan.settings, rules: applyPlanRules(before.rules, plan) });
  const ask = async () => {
    const asked = prompt.trim();
    if (!asked || busy) return;
    setBusy(true); setError(null); setNote(null); setChoice(null);
    try {
      const response = await fetch(`/api/projects/${props.projectId}/design-prompt`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: asked }),
      });
      const body = await response.json().catch(() => null) as { plan?: PromptPlan; plans?: PromptPlan[]; error?: string } | null;
      const plans = body?.plans?.length ? body.plans : body?.plan ? [body.plan] : [];
      if (!response.ok || plans.length === 0) { setError(body?.error ?? "Could not make a design right now. Try again."); return; }
      // The design as it is now, including any hand edits made while waiting.
      const now = latest.current;
      const after = resultOf(now, plans[0]);
      if (!sameSnapshot(after, snapshotOf(now))) { set(withCheckpoint(now, after, asked)); setPrompt(""); }
      if (plans.length > 1) setChoice({ before: now, plans, picked: 0 });
      setNote(plans[0].cannotDo || null);
    } catch {
      setError("Could not make a design right now. Try again.");
    } finally {
      setBusy(false);
    }
  };
  // The options stay offered only while the design is still one of them.
  const offered = choice && sameSnapshot(snapshotOf(design), resultOf(choice.before, choice.plans[choice.picked])) ? choice : null;
  const pick = (index: number) => {
    if (!offered) return;
    const after = resultOf(offered.before, offered.plans[index]);
    // Swaps the option in place: the version list keeps one entry for this prompt.
    const versions = design.versions.length && sameSnapshot(design.versions[design.versions.length - 1].state, snapshotOf(design))
      ? [...design.versions.slice(0, -1), { ...design.versions[design.versions.length - 1], state: after }] : design.versions;
    set({ ...after, versions });
    setChoice({ ...offered, picked: index });
    setNote(offered.plans[index].cannotDo || null);
  };
  return (
    <form className="cd-block" onSubmit={(event) => { event.preventDefault(); void ask(); }}>
      <label className="cd-block-title" htmlFor="cd-design-prompt">{design.rules.length > 0 ? "Change something" : "Describe what you want"}</label>
      <textarea id="cd-design-prompt" className={css.promptInput} rows={3} maxLength={MAX_PROMPT_CHARS} value={prompt}
        placeholder={design.rules.length > 0 ? "At 0:11, put 'good for skin' in the middle in pink" : "Captions behind the person, and when it says 50% off, bring it in from the top"}
        onChange={(event) => setPrompt(event.target.value)} />
      <div className={css.find}>
        <button type="submit" className="cd-btn cd-btn-primary cd-btn-md" disabled={busy || !prompt.trim() || !props.projectId}>{busy ? "Designing…" : "Make it"}</button>
        {busy && <span className={css.spinner} aria-hidden="true" />}
      </div>
      {error && <p className={css.error} role="alert">{error}</p>}
      {offered && (
        <div className="cd-chip-row" role="group" aria-label="Options">
          {offered.plans.map((plan, index) => (
            <button key={index} type="button" className="cd-chip" aria-pressed={offered.picked === index} onClick={() => pick(index)}>
              {plan.name || `Option ${index + 1}`}
            </button>
          ))}
        </div>
      )}
      {note && <p className={css.note} role="status">{note}</p>}
      {props.headProgress && <p className={css.note} role="status">Finding the person in the video… {props.headProgress.done} of {props.headProgress.total}</p>}
    </form>
  );
}

function Versions(props: SceneProps) {
  const { design, set } = useDesign(props);
  const [all, setAll] = useState(false);
  if (design.versions.length === 0) return null;
  const now = snapshotOf(design);
  const restore = (version: Version) => set(restoreVersion(design, version));
  const hidden = all ? 0 : Math.max(0, design.versions.length - RECENT_VERSIONS);
  return (
    <Block title="Versions" desc="Go back to any earlier design. Your edits are kept as a version too.">
      <ol className={`${css.list} ${css.cardList}`} aria-label="Versions" start={hidden + 1}>
        {design.versions.slice(hidden).map((version, index) => {
          const current = sameSnapshot(version.state, now);
          const time = versionTime(version.id);
          return (
            <li key={version.id} className={css.item} data-current={current || undefined}>
              <span className={css.kind}>{hidden + index + 1}</span>
              <span className={css.versionText}>
                <span className={css.text} title={version.label}>{version.label}</span>
                {time && <span className={css.versionTime}>{time}</span>}
              </span>
              <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" aria-pressed={current} disabled={current} onClick={() => restore(version)}>
                {current ? "Current" : "Go back"}
              </button>
            </li>
          );
        })}
      </ol>
      {design.versions.length > RECENT_VERSIONS && (
        <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" aria-expanded={all} onClick={() => setAll((value) => !value)}>
          {all ? "Show the latest only" : `Show all ${design.versions.length}`}
        </button>
      )}
    </Block>
  );
}

type Change = (key: keyof RuleStyle, value: RuleStyle[keyof RuleStyle] | undefined) => void;

function Select<T extends string>({ label, value, options, labels, onChange }: Readonly<{
  label: string; value: T | undefined; options: readonly T[]; labels: Readonly<Record<T, string>>; onChange: (value: T | undefined) => void;
}>) {
  return (
    <label className={css.field}>{label}
      <select className={css.textInput} value={value ?? ""} onChange={(event) => onChange((event.target.value || undefined) as T | undefined)}>
        <option value="">Auto</option>
        {options.map((option) => <option key={option} value={option}>{labels[option]}</option>)}
      </select>
    </label>
  );
}

function Slider({ label, field, values, fallback, step, change }: Readonly<{
  label: string; field: keyof typeof RANGES; values: RuleStyle; fallback: number; step: number; change: Change;
}>) {
  const [min, max] = RANGES[field];
  const value = values[field];
  return (
    <div className={css.field}>
      <span>{label}</span>
      <div className={css.control}>
        <input type="range" className="cd-panel-range" aria-label={label} min={min} max={max} step={step} value={value ?? fallback}
          onChange={(event) => change(field, Number(event.target.value))} />
        <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" disabled={value === undefined} aria-label={`Reset ${label}`} onClick={() => change(field, undefined)}>Auto</button>
      </div>
    </div>
  );
}

function Colour({ label, field, values, change, removable = false }: Readonly<{
  label: string; field: keyof typeof PICKER_DEFAULTS; values: RuleStyle; change: Change; removable?: boolean;
}>) {
  const value = values[field];
  return (
    <div className={css.field}>
      <span>{label}</span>
      <div className={css.control}>
        <input type="color" className={css.swatch} aria-label={label} value={value && value !== "none" ? value : PICKER_DEFAULTS[field]}
          data-unset={value === undefined || value === "none" || undefined} onChange={(event) => change(field, event.target.value)} />
        {removable && <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" aria-pressed={value === "none"} aria-label={`No ${label.toLowerCase()}`} onClick={() => change(field, "none")}>Off</button>}
        <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" disabled={value === undefined} aria-label={`Reset ${label.toLowerCase()}`} onClick={() => change(field, undefined)}>Auto</button>
      </div>
    </div>
  );
}

function Effects({ values, change }: Readonly<{ values: RuleStyle; change: Change }>) {
  const chosen = values.effects ?? [];
  const toggle = (effect: Effect) => {
    const next = chosen.includes(effect) ? chosen.filter((item) => item !== effect) : [...chosen, effect].slice(-SCENE_LIMITS.maxEffects);
    change("effects", next.length ? next : undefined);
  };
  return (
    <div className={css.field}>
      <span>Pick up to {SCENE_LIMITS.maxEffects}</span>
      <div className="cd-chip-row" role="group" aria-label="Effects">
        {EFFECTS.map((effect) => (
          <button key={effect} type="button" className="cd-chip" aria-pressed={chosen.includes(effect)} onClick={() => toggle(effect)}>{EFFECT_LABELS[effect]}</button>
        ))}
      </div>
    </div>
  );
}

const KEY_FIELDS = [["x", "Left to right", 0.01], ["y", "Top to bottom", 0.01], ["size", "Size", 0.05], ["rotation", "Tilt", 1], ["opacity", "Opacity", 0.05]] as const;

/** Keyframe steps: each moves the words on from the step before, at its own time. */
function Steps({ rule, change, nowSec }: Readonly<{ rule: Rule; change: Change; nowSec?: () => number | undefined }>) {
  const keys = rule.style.keys ?? [];
  const save = (next: readonly Key[]) => change("keys", next.length ? [...next].sort((a, b) => (a.from === b.from ? a.at - b.at : a.from === "end" ? 1 : -1)) : undefined);
  const edit = (id: string, patch: Partial<Key>) => save(keys.map((key) => {
    if (key.id !== id) return key;
    const next: Record<string, unknown> = { ...key, ...patch };
    for (const [field, value] of Object.entries(patch)) if (value === undefined) delete next[field];
    return next as Key;
  }));
  const add = () => {
    const last = keys.at(-1);
    // At the playhead when it is on these words, otherwise half a second after the last step.
    const at = Math.min(60, Math.round((nowSec?.() ?? (last ? last.at + 0.5 : 0.5)) * 100) / 100);
    save([...keys, { id: `k${Date.now().toString(36)}`, at: Math.max(0, at), size: (rule.style.size ?? 1) * 1.2 }].slice(0, SCENE_LIMITS.maxKeys));
  };
  return (
    <div className={css.field}>
      {keys.length === 0 && <p className={css.note}>Add a step to move, grow, turn, fade or recolour the words while they are shown.</p>}
      <ol className={`${css.list} ${css.cardList}`} aria-label="Steps">
        {keys.map((key, index) => (
          <li key={key.id} className={css.behindItem}>
            <div className={css.ruleHead}>
              <span className={css.text}>Step {index + 1}</span>
              <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" aria-label={`Remove step ${index + 1}`} onClick={() => save(keys.filter((item) => item.id !== key.id))}>Remove</button>
            </div>
            <div className={css.ruleBody}>
              <label className={css.field}>Seconds
                <input type="number" className={css.textInput} min={0} max={60} step={0.1} value={key.at} aria-label={`Step ${index + 1} seconds`}
                  onChange={(event) => { const at = Number(event.target.value); if (Number.isFinite(at)) edit(key.id, { at: Math.min(60, Math.max(0, at)) }); }} />
              </label>
              <label className={css.field}>Counted from
                <select className={css.textInput} value={key.from ?? "start"} onChange={(event) => edit(key.id, { from: event.target.value === "end" ? "end" : undefined })}>
                  <option value="start">When the words appear</option>
                  <option value="end">Before the words go</option>
                </select>
              </label>
              {KEY_FIELDS.map(([field, label, step]) => {
                const [min, max] = RANGES[field];
                const value = key[field];
                return (
                  <div key={field} className={css.field}>
                    <span>{label}</span>
                    <div className={css.control}>
                      <input type="range" className="cd-panel-range" aria-label={`Step ${index + 1} ${label}`} min={min} max={max} step={step}
                        value={value ?? (field === "size" ? rule.style.size ?? 1 : field === "opacity" ? 1 : field === "rotation" ? 0 : rule.style[field] ?? 0.5)}
                        onChange={(event) => edit(key.id, { [field]: Number(event.target.value) })} />
                      <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" disabled={value === undefined} aria-label={`Keep step ${index + 1} ${label.toLowerCase()}`} onClick={() => edit(key.id, { [field]: undefined })}>Keep</button>
                    </div>
                  </div>
                );
              })}
              <div className={css.field}>
                <span>Colour</span>
                <div className={css.control}>
                  <input type="color" className={css.swatch} aria-label={`Step ${index + 1} colour`} value={key.color ?? PICKER_DEFAULTS.color} data-unset={key.color === undefined || undefined}
                    onChange={(event) => edit(key.id, { color: event.target.value })} />
                  <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" disabled={key.color === undefined} aria-label={`Keep step ${index + 1} colour`} onClick={() => edit(key.id, { color: undefined })}>Keep</button>
                </div>
              </div>
              <Select label="Movement" value={key.ease} options={EASES} labels={EASE_LABELS} onChange={(value) => edit(key.id, { ease: value })} />
            </div>
          </li>
        ))}
      </ol>
      <button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" disabled={keys.length >= SCENE_LIMITS.maxKeys} onClick={add}>Add step</button>
    </div>
  );
}

function RuleEditor({ rule, change, nowSec }: Readonly<{ rule: Rule; change: Change; nowSec?: () => number | undefined }>) {
  const style = rule.style;
  const fonts = (label: string, field: "font" | "sinhalaFont", list: readonly Readonly<{ id: string; name: string }>[]) => (
    <Select label={label} value={style[field]} options={list.map((font) => font.id)}
      labels={Object.fromEntries(list.map((font) => [font.id, font.name]))} onChange={(value) => change(field, value)} />
  );
  const group = (title: string, children: React.ReactNode) => (
    <div className={css.group}>
      <h4 className={css.groupTitle}>{title}</h4>
      {children}
    </div>
  );
  return (
    <div className={css.ruleBody}>
      {group("Position", <>
        <Select label="Where" value={style.depth} options={DEPTHS} labels={DEPTH_LABELS} onChange={(value) => change("depth", value)} />
        <Slider label="Left to right" field="x" values={style} fallback={0.5} step={0.01} change={change} />
        <Slider label="Top to bottom" field="y" values={style} fallback={0.5} step={0.01} change={change} />
        <Slider label="Size" field="size" values={style} fallback={1} step={0.05} change={change} />
        <Slider label="Tilt" field="rotation" values={style} fallback={0} step={1} change={change} />
      </>)}
      {group("Arrives", <>
        <Select label="Arrives" value={style.from} options={ENTRANCES} labels={ENTRANCE_LABELS} onChange={(value) => change("from", value)} />
        <Select label="Movement" value={style.ease} options={EASES} labels={EASE_LABELS} onChange={(value) => change("ease", value)} />
        <Slider label="Arrival time (seconds)" field="duration" values={style} fallback={0.45} step={0.05} change={change} />
      </>)}
      {group("Text", <>
        {fonts("English font", "font", ENGLISH_FONT_INVENTORY)}
        {fonts("Sinhala font", "sinhalaFont", SINHALA_FONT_INVENTORY)}
        <Colour label="Text colour" field="color" values={style} change={change} />
        <Colour label="Second colour" field="color2" values={style} change={change} />
        <Colour label="Outline colour" field="outlineColor" values={style} change={change} />
        <Slider label="Outline thickness" field="outlineWidth" values={style} fallback={0.08} step={0.01} change={change} />
        <Slider label="Opacity" field="opacity" values={style} fallback={1} step={0.05} change={change} />
      </>)}
      {group("Box, glow and 3D", <>
        <Colour label="Box" field="boxColor" values={style} change={change} removable />
        <Colour label="Glow" field="glowColor" values={style} change={change} removable />
        <Colour label="3D sides" field="depthColor" values={style} change={change} removable />
      </>)}
      {group("Leaves and repeats", <>
        <Select label="Leaves" value={style.exit} options={ENTRANCES} labels={EXIT_LABELS} onChange={(value) => change("exit", value)} />
        <Slider label="Leaving time (seconds)" field="exitDuration" values={style} fallback={0.35} step={0.05} change={change} />
        <Select label="Repeats" value={style.loop} options={LOOPS} labels={LOOP_LABELS} onChange={(value) => change("loop", value)} />
        <Slider label="Repeat speed" field="loopSpeed" values={style} fallback={1} step={0.05} change={change} />
      </>)}
      {group("Effects", <>
        <Effects values={style} change={change} />
        <Colour label="Effect colour" field="effectColor" values={style} change={change} />
        <Select label="Effect area" value={style.effectArea} options={EFFECT_AREAS} labels={EFFECT_AREA_LABELS} onChange={(value) => change("effectArea", value)} />
      </>)}
      {group("Steps (keyframes)", <Steps rule={rule} change={change} nowSec={nowSec} />)}
    </div>
  );
}

function Instructions(props: SceneProps) {
  const { design, set } = useDesign(props);
  const [open, setOpen] = useState<string | null>(null);
  const [cueId, setCueId] = useState("all");
  const [words, setWords] = useState("");
  const [error, setError] = useState<string | null>(null);
  const cues = props.cues;

  const update = (id: string, key: keyof RuleStyle, value: unknown) => set({
    rules: design.rules.map((rule) => {
      if (rule.id !== id) return rule;
      const style: Record<string, unknown> = { ...rule.style, [key]: value };
      if (value === undefined) delete style[key];
      return { ...rule, style: style as RuleStyle };
    }),
  }, `scene:${id}:${key}`);

  const add = () => {
    setError(null);
    if (cueId === "all") {
      if (!design.rules.some((rule) => rule.target.kind === "all")) set({ rules: [...design.rules, { id: "all", target: { kind: "all" }, style: {} }] });
      setOpen("all");
      return;
    }
    const cue = cues.find((item) => item.id === cueId);
    const found = cue && findWords(cue.text, words.trim() || cue.text);
    if (!cue || !found) { setError("Those words are not in that caption."); return; }
    const id = `r${Date.now().toString(36)}`;
    set({ rules: [...design.rules, { id, target: { kind: "words", cueId: cue.id, atMs: cue.startMs, ...found }, style: { from: "top" } }] });
    setOpen(id);
    setWords("");
  };

  const located = (rule: Rule) => locateRule(rule, cues.map((item) => ({ cueId: item.id, text: item.text, startMs: item.startMs })));
  /** Seconds since these words appeared, when the playhead is on them. */
  const elapsedFor = (rule: Rule) => () => {
    const now = props.currentTimeMs?.();
    if (now === undefined) return undefined;
    const ids = rule.target.kind === "all" ? null : new Set((located(rule) ?? []).map((span) => span.cueId));
    const cue = cues.find((item) => (!ids || ids.has(item.id)) && now >= item.startMs && now < item.endMs);
    return cue ? (now - cue.startMs) / 1000 : undefined;
  };
  const [fixing, setFixing] = useState<Readonly<{ id: string; cueId: string; words: string }> | null>(null);
  const retarget = () => {
    if (!fixing) return;
    const cue = cues.find((item) => item.id === fixing.cueId);
    const found = cue && findWords(cue.text, fixing.words.trim() || cue.text);
    if (!cue || !found) { setError("Those words are not in that caption."); return; }
    setError(null);
    set({ rules: design.rules.map((rule) => (rule.id === fixing.id ? { ...rule, target: { kind: "words", cueId: cue.id, atMs: cue.startMs, ...found } } : rule)) });
    setFixing(null);
  };

  const describe = (rule: Rule) => {
    const target = rule.target;
    if (target.kind === "all") return { title: "All captions", stale: false };
    const found = located(rule);
    const cue = cues.find((item) => item.id === found?.[0].cueId);
    return { title: `${cue ? `${clock(cue.startMs)} ` : ""}“${target.text}”`, stale: !cue };
  };

  return (
    <>
    <Block title="Instructions" desc={design.rules.length === 0
      ? "Nothing yet. Describe what you want above, or add one below."
      : "Press one to change exactly how those words look and move."}>
      <ul className={css.rules} aria-label="Instructions">
        {design.rules.map((rule) => {
          const { title, stale } = describe(rule);
          const expanded = open === rule.id;
          return (
            <li key={rule.id} className={css.ruleCard} data-open={expanded || undefined}>
              <div className={css.ruleHead}>
                <button type="button" className={css.ruleTitle} aria-expanded={expanded} onClick={() => setOpen(expanded ? null : rule.id)}>
                  <span className={css.text}>{title}</span>
                  <span className={css.kind}>{ruleSummary(rule.style)}</span>
                </button>
                <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" aria-label={`Remove ${title}`}
                  onClick={() => set({ rules: design.rules.filter((item) => item.id !== rule.id) })}>Remove</button>
              </div>
              {stale && (
                <div className={css.addRule}>
                  <p className={css.error}>These words are no longer in the captions, so this is not applied. Choose which words it is for now.</p>
                  {fixing?.id === rule.id ? (
                    <>
                      <label className={css.field}>Caption
                        <select className={css.textInput} value={fixing.cueId} onChange={(event) => setFixing({ ...fixing, cueId: event.target.value })}>
                          {cues.map((cue) => <option key={cue.id} value={cue.id}>{clock(cue.startMs)} {cue.text.slice(0, 40)}</option>)}
                        </select>
                      </label>
                      <input className={css.textInput} aria-label="New words" placeholder="Words (empty for the whole caption)" value={fixing.words} onChange={(event) => setFixing({ ...fixing, words: event.target.value })} />
                      <button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" onClick={retarget}>Use these words</button>
                    </>
                  ) : (
                    <button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" onClick={() => {
                      const at = rule.target.kind === "words" ? rule.target.atMs ?? 0 : 0;
                      const near = cues.reduce<Cue | undefined>((best, cue) => (!best || Math.abs(cue.startMs - at) < Math.abs(best.startMs - at) ? cue : best), undefined);
                      if (near) setFixing({ id: rule.id, cueId: near.id, words: "" });
                    }}>Choose words</button>
                  )}
                </div>
              )}
              {expanded && (
                <>
                  <RuleEditor rule={rule} change={(key, value) => update(rule.id, key, value)} nowSec={elapsedFor(rule)} />
                  <button type="button" className={`cd-btn cd-btn-secondary cd-btn-sm ${css.done}`} onClick={() => setOpen(null)}>Done</button>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </Block>
    <Block title="Add an instruction" desc="For all captions, or for some words in one caption.">
      <div className={css.addRule}>
        <label className={css.field}>Add for
          <select className={css.textInput} value={cueId} onChange={(event) => { setCueId(event.target.value); setError(null); }}>
            <option value="all">All captions</option>
            {cues.map((cue) => <option key={cue.id} value={cue.id}>{clock(cue.startMs)} {cue.text.slice(0, 40)}</option>)}
          </select>
        </label>
        {cueId !== "all" && (
          <input className={css.textInput} aria-label="Words" placeholder="Words (empty for the whole caption)" value={words} onChange={(event) => setWords(event.target.value)} />
        )}
        <button type="button" className="cd-btn cd-btn-secondary cd-btn-md" onClick={add}>Add instruction</button>
        {error && <p className={css.error} role="alert">{error}</p>}
      </div>
    </Block>
    </>
  );
}

export function ScenePanel(props: SceneProps) {
  return (
    <BlockStack testId="design-scene">
      <AskBox {...props} />
      <Versions {...props} />
      {!props.basic && <Instructions {...props} />}
    </BlockStack>
  );
}

/** The team's colours and fonts, used by the brand look, badges, the progress bar and prompts. */
export function BrandKitPanel(props: DesignProps) {
  const { design, set } = useDesign(props);
  const brand = brandOf(design);
  const colour = (label: string, key: "copper" | "light" | "deep") => (
    <div className={css.field}>
      <span>{label}</span>
      <div className={css.control}>
        <input type="color" className={css.swatch} aria-label={label} value={brand[key]} onChange={(event) => set({ brand: { ...brand, [key]: event.target.value } }, `brand:${key}`)} />
      </div>
    </div>
  );
  const font = (label: string, key: "font" | "sinhalaFont", list: readonly Readonly<{ id: string; name: string }>[]) => (
    <label className={css.field}>{label}
      <select className={css.textInput} value={brand[key] ?? ""} onChange={(event) => set({ brand: { ...brand, [key]: event.target.value || undefined } })}>
        <option value="">None</option>
        {list.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
  );
  return (
    <BlockStack>
      <Block title="Brand colours" desc="Used by the brand look, titles behind the person, badges, the progress bar and Describe it.">
        <div className={css.swatchRow}>
          {colour("Main colour", "copper")}
          {colour("Light colour", "light")}
          {colour("Dark colour", "deep")}
        </div>
      </Block>
      <Block title="Brand fonts">
        {font("Brand English font", "font", ENGLISH_FONT_INVENTORY)}
        {font("Brand Sinhala font", "sinhalaFont", SINHALA_FONT_INVENTORY)}
      </Block>
      <button type="button" className={`cd-btn cd-btn-ghost cd-btn-sm ${css.reset}`} disabled={!design.brand} onClick={() => set({ brand: undefined })}>Back to Cosmetics.lk colours</button>
    </BlockStack>
  );
}

/** Whether layouts and looks use their own word highlight, the caption's word highlight settings, or none. */
export function HighlightModeChoice(props: DesignProps) {
  const { design, set } = useDesign(props);
  const value: HighlightMode = design.highlight ?? "look";
  return (
    <Block title="Word highlight with layouts" desc="Which word highlight a layout or look uses.">
      <div className="cd-chip-row" role="group" aria-label="Word highlight with layouts">
        {HIGHLIGHT_MODES.map((mode) => (
          <button key={mode} type="button" className="cd-chip" aria-pressed={value === mode} onClick={() => set({ highlight: mode === "look" ? undefined : mode })}>{HIGHLIGHT_MODE_LABELS[mode]}</button>
        ))}
      </div>
    </Block>
  );
}

/** Colours of the offer badges and the progress bar. */
export function AccentColours(props: DesignProps) {
  const { design, set } = useDesign(props);
  const row = (label: string, key: "badgeColor" | "barColor") => (
    <div className={css.field}>
      <span>{label}</span>
      <div className={css.control}>
        <input type="color" className={css.swatch} aria-label={label} value={design[key] ?? brandOf(design).copper} onChange={(event) => set({ [key]: event.target.value }, `scene:${key}`)} />
        <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" disabled={!design[key]} aria-label={`Reset ${label.toLowerCase()}`} onClick={() => set({ [key]: undefined })}>Auto</button>
      </div>
    </div>
  );
  return <Block title="Colours" desc="Auto uses the brand colour."><div className={css.swatchRow}>{row("Badge colour", "badgeColor")}{row("Progress bar colour", "barColor")}</div></Block>;
}

/** Shown instead of the style tools until the video has captions. */
export function CaptionsFirst() {
  return (
    <div className={`cd-panel-section ${css.panel}`} data-testid="design-locked">
      <p className={css.note}><strong>Transcribe your video first</strong> to unlock this.</p>
    </div>
  );
}
