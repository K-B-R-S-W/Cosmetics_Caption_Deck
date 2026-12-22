"use client";

import React, { useEffect, useRef, useState } from "react";
import css from "./SmartStylesPanel.module.css";
import { useDesign, type DesignProps } from "./DesignPanels";
import { BRAND, restoreVersion, sameSnapshot, snapshotOf, withCheckpoint, type Version } from "@/lib/captions/design";
import { MAX_PROMPT_CHARS, applyPlanRules, findWords, type PromptPlan } from "@/lib/captions/designPrompt";
import {
  DEPTHS, DEPTH_LABELS, EASES, EASE_LABELS, ENTRANCES, ENTRANCE_LABELS, PICKER_DEFAULTS, RANGES, locateRule,
  type Rule, type RuleStyle,
} from "@/lib/captions/scene";
import { headTopAt, titleYFor } from "@/lib/segmentation/personSegmenter";
import { ENGLISH_FONT_INVENTORY, SINHALA_FONT_INVENTORY } from "@/lib/fonts/fontInventory";

type Cue = Readonly<{ id: string; text: string; startMs: number; endMs: number }>;
export type SceneProps = DesignProps & Readonly<{ cues: readonly Cue[] }>;

const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0")}`;

/**
 * Gives text that goes behind the person a height just above their head, measured once from a few
 * moments of the video and saved, so preview and export agree and it can still be moved by hand.
 */
async function aboveHead(rules: readonly Rule[], file: File | null | undefined, cues: readonly Cue[]): Promise<readonly Rule[]> {
  const needs = (rule: Rule) => rule.style.depth === "behind" && rule.style.y === undefined;
  if (!file || cues.length === 0 || !rules.some(needs)) return rules;
  const moments = [0.1, 0.5, 0.9].map((share) => cues[Math.floor(share * (cues.length - 1))]);
  const heads: number[] = [];
  for (const cue of moments) {
    try {
      const head = await headTopAt(file, (cue.startMs + cue.endMs) / 2000);
      if (head !== null) heads.push(head);
    } catch { /* the usual height is used */ }
  }
  if (heads.length === 0) return rules;
  const y = titleYFor(heads.sort((a, b) => a - b)[Math.floor(heads.length / 2)]);
  return rules.map((rule) => (needs(rule) ? { ...rule, style: { ...rule.style, y } } : rule));
}

function AskBox(props: SceneProps) {
  const { design, set } = useDesign(props);
  const latest = useRef(design);
  useEffect(() => { latest.current = design; }, [design]);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const ask = async () => {
    const asked = prompt.trim();
    if (!asked || busy) return;
    setBusy(true); setError(null); setNote(null);
    try {
      const response = await fetch(`/api/projects/${props.projectId}/design-prompt`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: asked }),
      });
      const body = await response.json().catch(() => null) as { plan?: PromptPlan; error?: string } | null;
      if (!response.ok || !body?.plan) { setError(body?.error ?? "Could not make a design right now. Try again."); return; }
      const { plan } = body;
      const placed = await aboveHead(applyPlanRules(latest.current.rules, plan), props.videoFile, props.cues);
      const heights = new Map(placed.map((rule) => [rule.id, rule.style.y]));
      // The design as it is now, including any hand edits made while waiting.
      const now = latest.current;
      const rules = applyPlanRules(now.rules, plan).map((rule) => (rule.style.y === undefined && heights.get(rule.id) !== undefined
        ? { ...rule, style: { ...rule.style, y: heights.get(rule.id) } } : rule));
      const after = { ...snapshotOf(now), ...plan.settings, rules };
      if (!sameSnapshot(after, snapshotOf(now))) { set(withCheckpoint(now, after, asked)); setPrompt(""); }
      setNote(plan.cannotDo || null);
    } catch {
      setError("Could not make a design right now. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className={css.prompt} onSubmit={(event) => { event.preventDefault(); void ask(); }}>
      <label className={css.heading} htmlFor="cd-design-prompt">{design.rules.length > 0 ? "Change something" : "Describe what you want"}</label>
      <textarea id="cd-design-prompt" className={css.promptInput} rows={3} maxLength={MAX_PROMPT_CHARS} value={prompt}
        placeholder={design.rules.length > 0 ? "At 0:11, put 'good for skin' in the middle in pink" : "Captions behind the person, and when it says 50% off, bring it in from the top"}
        onChange={(event) => setPrompt(event.target.value)} />
      <div className={css.find}>
        <button type="submit" className="cd-btn cd-btn-primary cd-btn-md" disabled={busy || !prompt.trim() || !props.projectId}>{busy ? "Designing…" : "Make it"}</button>
        {busy && <span className={css.spinner} aria-hidden="true" />}
      </div>
      {error && <p className={css.error} role="alert">{error}</p>}
      {note && <p className={css.note} role="status">{note}</p>}
    </form>
  );
}

function Versions(props: SceneProps) {
  const { design, set } = useDesign(props);
  if (design.versions.length === 0) return null;
  const now = snapshotOf(design);
  const restore = (version: Version) => set(restoreVersion(design, version));
  return (
    <section>
      <h3 className={css.heading}>Versions</h3>
      <ol className={css.list} aria-label="Versions">
        {design.versions.map((version, index) => {
          const current = sameSnapshot(version.state, now);
          return (
            <li key={version.id} className={css.item}>
              <span className={css.kind}>{index + 1}</span>
              <span className={css.text} title={version.label}>{version.label}</span>
              <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" aria-pressed={current} disabled={current} onClick={() => restore(version)}>
                {current ? "Current" : "Go back"}
              </button>
            </li>
          );
        })}
      </ol>
    </section>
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

function RuleEditor({ rule, change }: Readonly<{ rule: Rule; change: Change }>) {
  const style = rule.style;
  const fonts = (label: string, field: "font" | "sinhalaFont", list: readonly Readonly<{ id: string; name: string }>[]) => (
    <Select label={label} value={style[field]} options={list.map((font) => font.id)}
      labels={Object.fromEntries(list.map((font) => [font.id, font.name]))} onChange={(value) => change(field, value)} />
  );
  return (
    <div className={css.ruleBody}>
      <Select label="Where" value={style.depth} options={DEPTHS} labels={DEPTH_LABELS} onChange={(value) => change("depth", value)} />
      <Select label="Arrives" value={style.from} options={ENTRANCES} labels={ENTRANCE_LABELS} onChange={(value) => change("from", value)} />
      <Select label="Movement" value={style.ease} options={EASES} labels={EASE_LABELS} onChange={(value) => change("ease", value)} />
      <Slider label="Arrival time (seconds)" field="duration" values={style} fallback={0.45} step={0.05} change={change} />
      <Slider label="Left to right" field="x" values={style} fallback={0.5} step={0.01} change={change} />
      <Slider label="Top to bottom" field="y" values={style} fallback={0.5} step={0.01} change={change} />
      <Slider label="Size" field="size" values={style} fallback={1} step={0.05} change={change} />
      <Slider label="Tilt" field="rotation" values={style} fallback={0} step={1} change={change} />
      {fonts("English font", "font", ENGLISH_FONT_INVENTORY)}
      {fonts("Sinhala font", "sinhalaFont", SINHALA_FONT_INVENTORY)}
      <Colour label="Text colour" field="color" values={style} change={change} />
      <Colour label="Second colour" field="color2" values={style} change={change} />
      <Colour label="Outline colour" field="outlineColor" values={style} change={change} />
      <Slider label="Outline thickness" field="outlineWidth" values={style} fallback={0.08} step={0.01} change={change} />
      <Colour label="Box" field="boxColor" values={style} change={change} removable />
      <Colour label="Glow" field="glowColor" values={style} change={change} removable />
      <Colour label="3D sides" field="depthColor" values={style} change={change} removable />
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

  const describe = (rule: Rule) => {
    const target = rule.target;
    if (target.kind === "all") return { title: "All captions", stale: false };
    const found = locateRule(rule, cues.map((item) => ({ cueId: item.id, text: item.text, startMs: item.startMs })));
    const cue = cues.find((item) => item.id === found?.[0].cueId);
    return { title: `${cue ? `${clock(cue.startMs)} ` : ""}“${target.text}”`, stale: !cue };
  };

  return (
    <section>
      <h3 className={css.heading}>Instructions</h3>
      {design.rules.length === 0 && <p className={css.note}>Nothing yet. Describe what you want above, or add one yourself.</p>}
      <ul className={css.rules} aria-label="Instructions">
        {design.rules.map((rule) => {
          const { title, stale } = describe(rule);
          const expanded = open === rule.id;
          return (
            <li key={rule.id} className={css.behindItem}>
              <div className={css.ruleHead}>
                <button type="button" className={css.ruleTitle} aria-expanded={expanded} onClick={() => setOpen(expanded ? null : rule.id)}>
                  <span className={css.text}>{title}</span>
                  <span className={css.kind}>{[rule.style.depth && DEPTH_LABELS[rule.style.depth], rule.style.from && ENTRANCE_LABELS[rule.style.from]].filter(Boolean).join(" · ") || "Look"}</span>
                </button>
                <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" aria-label={`Remove ${title}`}
                  onClick={() => set({ rules: design.rules.filter((item) => item.id !== rule.id) })}>Remove</button>
              </div>
              {stale && <p className={css.error}>These words are no longer in the captions, so this is not applied. Remove it or ask again.</p>}
              {expanded && <RuleEditor rule={rule} change={(key, value) => update(rule.id, key, value)} />}
            </li>
          );
        })}
      </ul>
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
    </section>
  );
}

export function ScenePanel(props: SceneProps) {
  return (
    <div className={`cd-panel-section ${css.panel}`} data-testid="design-scene">
      <AskBox {...props} />
      <Versions {...props} />
      <Instructions {...props} />
    </div>
  );
}

/** Colours of the offer badges and the progress bar. */
export function AccentColours(props: DesignProps) {
  const { design, set } = useDesign(props);
  const row = (label: string, key: "badgeColor" | "barColor") => (
    <div className={css.field}>
      <span>{label}</span>
      <div className={css.control}>
        <input type="color" className={css.swatch} aria-label={label} value={design[key] ?? BRAND.copper} onChange={(event) => set({ [key]: event.target.value }, `scene:${key}`)} />
        <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" disabled={!design[key]} aria-label={`Reset ${label.toLowerCase()}`} onClick={() => set({ [key]: undefined })}>Auto</button>
      </div>
    </div>
  );
  return <div className="cd-panel-section">{row("Badge colour", "badgeColor")}{row("Progress bar colour", "barColor")}</div>;
}

/** Shown instead of the style tools until the video has captions. */
export function CaptionsFirst({ actions }: Readonly<{ actions: React.ReactNode }>) {
  return (
    <div className={`cd-panel-section ${css.panel}`} data-testid="design-locked">
      <p className={css.note}><strong>Transcribe your video first.</strong> Smart Styles works on your captions, so it opens once they are there.</p>
      {actions}
    </div>
  );
}
