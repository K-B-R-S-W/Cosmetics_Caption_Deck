"use client";

import React, { useState, useSyncExternalStore } from "react";
import css from "./SmartStylesPanel.module.css";
import type { CaptionCommand } from "@/lib/captions";
import type { ProjectDocument } from "@/lib/captions/document";
import {
  BACKGROUNDS, BACKGROUND_LABELS, BADGE_CORNERS, BADGE_CORNER_LABELS, DEFAULT_DESIGN, DESIGN_LIMITS, LAYOUTS, LAYOUT_LABELS, LOOKS, LOOK_LABELS,
  MOTIONS, MOTION_LABELS, TEMPLATES, fallbackKeyWord, suggestBadges, surpriseCombo,
  type Badge, type Combo, type DesignSettings,
} from "@/lib/captions/design";
import { MAX_PROMPT_CHARS, type DesignChoice } from "@/lib/captions/designPrompt";
import { keyWordFor, resolveSmartStyle } from "@/lib/captions/smartStyle";
import { headTopAt, titleYFor } from "@/lib/segmentation/personSegmenter";

export type DesignProps = Readonly<{
  document: ProjectDocument;
  dispatch: (command: CaptionCommand) => void;
  projectId?: string;
  videoFile?: File | null;
  /** The playhead, for new badges. */
  currentTimeMs?: () => number;
}>;

export function useDesign({ document, dispatch }: Pick<DesignProps, "document" | "dispatch">) {
  const settings = resolveSmartStyle(document.smartStyle);
  const design = settings.design ?? DEFAULT_DESIGN;
  const set = (patch: Partial<DesignSettings>) => dispatch({
    type: "setProjectEffect", key: "smartStyle",
    value: { ...settings, design: { ...design, ...patch } } as unknown as Record<string, unknown>,
  });
  return { settings, design, set };
}

function Chips<T extends string>({ label, value, options, labels, onPick }: Readonly<{
  label: string; value: T; options: readonly T[]; labels: Readonly<Record<T, string>>; onPick: (value: T) => void;
}>) {
  return (
    <>
      <h3 className={css.heading}>{label}</h3>
      <div className="cd-chip-row" role="group" aria-label={label}>
        {options.map((option) => (
          <button key={option} type="button" className="cd-chip" aria-pressed={value === option} onClick={() => onPick(option)}>{labels[option]}</button>
        ))}
      </div>
    </>
  );
}

function Switch({ label, checked, onChange }: Readonly<{ label: string; checked: boolean; onChange: (checked: boolean) => void }>) {
  return (
    <label className={css.switchRow}>
      <input type="checkbox" role="switch" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

const SAVED_KEY = "captiondeck:saved-design";
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const readSaved = () => { try { return window.localStorage.getItem(SAVED_KEY); } catch { return null; } };

export function TemplatesPanel(props: DesignProps) {
  const { design, set } = useDesign(props);
  const saved = useSyncExternalStore(subscribe, readSaved, () => null);
  const apply = (combo: Combo) => set({ layout: combo.layout, look: combo.look, motion: combo.motion });
  const same = (combo: Combo) => combo.layout === design.layout && combo.look === design.look && combo.motion === design.motion;
  const save = () => {
    try { window.localStorage.setItem(SAVED_KEY, JSON.stringify({ layout: design.layout, look: design.look, motion: design.motion })); } catch { /* private window */ }
    listeners.forEach((listener) => listener());
  };
  let mine: Combo | null = null;
  try { mine = saved ? JSON.parse(saved) as Combo : null; } catch { mine = null; }
  return (
    <div className={`cd-panel-section ${css.panel}`} data-testid="design-templates">
      <div className={css.find}>
        <button type="button" className="cd-btn cd-btn-primary cd-btn-md" onClick={() => apply(surpriseCombo(design))}>Surprise me</button>
        <button type="button" className="cd-btn cd-btn-ghost cd-btn-md" onClick={() => apply(DEFAULT_DESIGN)}>Plain</button>
      </div>
      <div className={css.templates} role="group" aria-label="Templates">
        {TEMPLATES.map((template) => (
          <button key={template.id} type="button" className={css.template} data-look={template.look} aria-pressed={same(template)} onClick={() => apply(template)}>
            <span className={css.templateSample} data-look={template.look} aria-hidden="true">Aa</span>
            <span className={css.packName}>{template.label}</span>
          </button>
        ))}
      </div>
      <div className={css.find}>
        <button type="button" className="cd-btn cd-btn-secondary cd-btn-md" onClick={save} disabled={design.layout === "standard" && design.look === "none"}>Save mine</button>
        {mine && <button type="button" className="cd-btn cd-btn-secondary cd-btn-md" aria-pressed={same(mine)} onClick={() => apply(mine!)}>Use my saved design</button>}
      </div>
      {props.projectId && <PromptBox {...props} />}
    </div>
  );
}

function PromptBox(props: DesignProps) {
  const { set } = useDesign(props);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ask = async () => {
    if (!prompt.trim() || busy) return;
    setBusy(true); setError(null);
    try {
      const response = await fetch(`/api/projects/${props.projectId}/design-prompt`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: prompt.trim() }),
      });
      const body = await response.json().catch(() => null) as { choice?: DesignChoice; error?: string } | null;
      if (!response.ok || !body?.choice) { setError(body?.error ?? "Could not make a design right now. Try again."); return; }
      set(body.choice);
    } catch {
      setError("Could not make a design right now. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className={css.prompt} onSubmit={(event) => { event.preventDefault(); void ask(); }}>
      <label className={css.heading} htmlFor="cd-design-prompt">Describe the look</label>
      <textarea id="cd-design-prompt" className={css.promptInput} rows={2} maxLength={MAX_PROMPT_CHARS} value={prompt}
        placeholder="Modern weekend sale, lots of energy" onChange={(event) => setPrompt(event.target.value)} />
      <div className={css.find}>
        <button type="submit" className="cd-btn cd-btn-secondary cd-btn-md" disabled={busy || !prompt.trim()}>{busy ? "Designing…" : "Make it"}</button>
        {busy && <span className={css.spinner} aria-hidden="true" />}
      </div>
      {error && <p className={css.error} role="alert">{error}</p>}
    </form>
  );
}

export function LayoutPanel(props: DesignProps) {
  const { design, set } = useDesign(props);
  return (
    <div className={`cd-panel-section ${css.panel}`} data-testid="design-parts">
      <Chips label="Layout" value={design.layout} options={LAYOUTS} labels={LAYOUT_LABELS} onPick={(layout) => set({ layout })} />
      <Chips label="Look" value={design.look} options={LOOKS} labels={LOOK_LABELS} onPick={(look) => set({ look })} />
      <Chips label="Motion" value={design.motion} options={MOTIONS} labels={MOTION_LABELS} onPick={(motion) => set({ motion })} />
      <p className={css.note}>Layouts make the important word big. Use “Find them” under Key words to pick it well.</p>
    </div>
  );
}

export function ExtrasPanel(props: DesignProps) {
  const { design, set } = useDesign(props);
  return (
    <div className={`cd-panel-section ${css.panel}`} data-testid="design-extras">
      <Switch label="Punch-in zoom on key lines" checked={design.zoom} onChange={(zoom) => set({ zoom })} />
      <Switch label="Sound effects" checked={design.sound} onChange={(sound) => set({ sound })} />
      <Switch label="Progress bar" checked={design.progress} onChange={(progress) => set({ progress })} />
      <Chips label="Background" value={design.background} options={BACKGROUNDS} labels={BACKGROUND_LABELS} onPick={(background) => set({ background })} />
      <p className={css.note}>Zoom and sounds follow the key words and lines, so press “Find them” first.</p>
    </div>
  );
}

export function BehindPanel(props: DesignProps) {
  const { settings, design, set } = useDesign(props);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const titles = new Map(design.behind.map((title) => [title.cueId, title]));
  const suggestion = (cueId: string, text: string) => {
    const words = text.trim().split(/\s+/u);
    return (words[keyWordFor(settings, cueId, text) ?? fallbackKeyWord(text)] ?? "").slice(0, DESIGN_LIMITS.maxTitleChars);
  };
  const toggle = async (cue: ProjectDocument["cues"][number]) => {
    setError(null);
    if (titles.has(cue.id)) { set({ behind: design.behind.filter((title) => title.cueId !== cue.id) }); return; }
    let y: number = DESIGN_LIMITS.titleDefaultY;
    if (props.videoFile) {
      setBusy(cue.id);
      try {
        const headTop = await headTopAt(props.videoFile, (cue.startMs + Math.min(500, (cue.endMs - cue.startMs) / 2)) / 1000);
        if (headTop === null) setError("No person was found at that moment, so the title will not show there.");
        else y = titleYFor(headTop);
      } catch {
        setError("Could not look at the video. The title was placed near the top.");
      } finally {
        setBusy(null);
      }
    }
    set({ behind: [...design.behind, { cueId: cue.id, text: suggestion(cue.id, cue.text), y }] });
  };
  const edit = (cueId: string, patch: Readonly<{ text?: string; y?: number }>) =>
    set({ behind: design.behind.map((title) => title.cueId === cueId ? { ...title, ...patch } : title) });

  if (props.document.cues.length === 0) return <div className="cd-panel-section"><p className={css.note}>Add captions first.</p></div>;
  return (
    <div className={`cd-panel-section ${css.panel}`} data-testid="design-behind">
      <p className={css.note}>A big title behind the person while that caption is on screen. One or two words work best.</p>
      {error && <p className={css.error} role="alert">{error}</p>}
      <ul className={css.list} aria-label="Titles behind the person">
        {props.document.cues.map((cue) => {
          const title = titles.get(cue.id);
          return (
            <li key={cue.id} className={css.behindItem}>
              <label className={css.behindToggle}>
                <input type="checkbox" checked={Boolean(title)} disabled={busy !== null} onChange={() => void toggle(cue)} />
                <span className={css.text}>{cue.text}</span>
                {busy === cue.id && <span className={css.spinner} aria-hidden="true" />}
              </label>
              {title && (
                <div className={css.behindEdit}>
                  <input className={css.textInput} aria-label="Title text" defaultValue={title.text} maxLength={DESIGN_LIMITS.maxTitleChars}
                    key={title.text} onBlur={(event) => { if (event.target.value.trim()) edit(cue.id, { text: event.target.value.trim() }); }} />
                  <input type="range" className="cd-panel-range" aria-label="Title height" min={DESIGN_LIMITS.titleMinY} max={DESIGN_LIMITS.titleMaxY} step={0.005}
                    value={title.y} onChange={(event) => edit(cue.id, { y: Number(event.target.value) })} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function BadgesPanel(props: DesignProps) {
  const { design, set } = useDesign(props);
  const cues = props.document.cues;
  const offered = suggestBadges(cues).filter((offer) => !design.badges.some((badge) => badge.text === offer.text));
  const add = (badge: Badge) => set({ badges: [...design.badges, badge] });
  const edit = (id: string, patch: Partial<Badge>) => set({ badges: design.badges.map((badge) => badge.id === id ? { ...badge, ...patch } : badge) });
  const addHere = () => {
    const at = Math.max(0, Math.round(props.currentTimeMs?.() ?? 0));
    add({ id: `badge-${Date.now()}`, text: "New offer", startMs: at, endMs: at + 3000, corner: "top-right" });
  };
  return (
    <div className={`cd-panel-section ${css.panel}`} data-testid="design-badges">
      {offered.length > 0 && (
        <>
          <h3 className={css.heading}>Found in your captions</h3>
          <div className="cd-chip-row">
            {offered.map((offer) => <button key={offer.text} type="button" className="cd-chip" onClick={() => add(offer)}>+ {offer.text}</button>)}
          </div>
          <p className={css.note}>Check the wording and figures before you use them.</p>
        </>
      )}
      <button type="button" className="cd-btn cd-btn-secondary cd-btn-md" onClick={addHere}>Add a badge here</button>
      <ul className={css.list} aria-label="Badges">
        {design.badges.map((badge) => (
          <li key={badge.id} className={css.behindItem}>
            <input className={css.textInput} aria-label="Badge text" defaultValue={badge.text} key={badge.text} maxLength={DESIGN_LIMITS.maxBadgeChars}
              onBlur={(event) => { if (event.target.value.trim()) edit(badge.id, { text: event.target.value.trim() }); }} />
            <div className={css.behindEdit}>
              <select className={css.textInput} aria-label="Badge corner" value={badge.corner} onChange={(event) => edit(badge.id, { corner: event.target.value as Badge["corner"] })}>
                {BADGE_CORNERS.map((corner) => <option key={corner} value={corner}>{BADGE_CORNER_LABELS[corner]}</option>)}
              </select>
              <label className={css.seconds}>From
                <input className={css.textInput} type="number" min={0} step={0.5} value={badge.startMs / 1000}
                  onChange={(event) => { const startMs = Math.max(0, Number(event.target.value) * 1000); edit(badge.id, { startMs, endMs: Math.max(badge.endMs, startMs + 500) }); }} />
              </label>
              <label className={css.seconds}>To
                <input className={css.textInput} type="number" min={0.5} step={0.5} value={badge.endMs / 1000}
                  onChange={(event) => edit(badge.id, { endMs: Math.max(badge.startMs + 500, Number(event.target.value) * 1000) })} />
              </label>
              <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" onClick={() => set({ badges: design.badges.filter((item) => item.id !== badge.id) })}>Remove</button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
