"use client";

import React, { useState } from "react";
import css from "./SmartStylesPanel.module.css";
import type { CaptionCommand } from "@/lib/captions";
import type { ProjectDocument } from "@/lib/captions/document";
import {
  BACKGROUNDS, BACKGROUND_LABELS, BADGE_CORNERS, BADGE_CORNER_LABELS, DEFAULT_DESIGN, DESIGN_LIMITS, LAYOUTS, LAYOUT_LABELS, LOOKS, LOOK_LABELS,
  MOTIONS, MOTION_LABELS, TEMPLATES, fallbackKeyWord, savedDesignOf, suggestBadges, surpriseCombo, withSavedDesign,
  type Badge, type Combo, type DesignSettings,
} from "@/lib/captions/design";
import { keyWordFor, resolveSmartStyle } from "@/lib/captions/smartStyle";
import { headTopAt, titleYFor } from "@/lib/segmentation/personSegmenter";
import { useSavedDesigns } from "./useSavedDesigns";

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
  const set = (patch: Partial<DesignSettings>, interactionId?: string) => dispatch({
    type: "setProjectEffect", key: "smartStyle", ...(interactionId ? { interactionId } : {}),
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

/** Designs kept for other videos: in the account, or this browser until that is switched on. */
function SavedDesigns(props: DesignProps) {
  const { design, set } = useDesign(props);
  const store = useSavedDesigns();
  const [name, setName] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);
  const current = JSON.stringify(savedDesignOf(design));
  return (
    <section aria-label="My designs">
      <h3 className={css.heading}>My designs</h3>
      <form className={css.find} onSubmit={(event) => { event.preventDefault(); void store.save(name, savedDesignOf(design)).then((ok) => { if (ok) setName(""); }); }}>
        <input className={css.textInput} aria-label="Design name" placeholder="Name this design" maxLength={60} value={name} onChange={(event) => setName(event.target.value)} />
        <button type="submit" className="cd-btn cd-btn-secondary cd-btn-md" disabled={!name.trim() || store.where === "loading"}>Save mine</button>
      </form>
      {store.where === "browser" && <p className={css.note}>Kept in this browser for now.</p>}
      {store.error && <p className={css.error} role="alert">{store.error}</p>}
      {store.designs.length > 0 && (
        <ul className={css.list} aria-label="Saved designs">
          {store.designs.map((entry) => {
            const using = JSON.stringify(entry.design) === current;
            return (
              <li key={entry.id} className={css.item}>
                <span className={css.text} title={entry.name}>{entry.name}</span>
                <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" aria-pressed={using} disabled={using} onClick={() => set(withSavedDesign(design, entry.design))}>{using ? "In use" : "Use"}</button>
                {confirming === entry.id
                  ? <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" aria-label={`Confirm delete ${entry.name}`} onClick={() => { setConfirming(null); void store.remove(entry.id); }}>Delete it</button>
                  : <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" aria-label={`Delete ${entry.name}`} onClick={() => setConfirming(entry.id)}>Delete</button>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function TemplatesPanel(props: DesignProps & Readonly<{ heading?: boolean }>) {
  const { design, set } = useDesign(props);
  const apply = (combo: Combo) => set({ layout: combo.layout, look: combo.look, motion: combo.motion });
  const same = (combo: Combo) => combo.layout === design.layout && combo.look === design.look && combo.motion === design.motion;
  return (
    <div className={`cd-panel-section ${css.panel}`} data-testid="design-templates">
      {props.heading && <h3 className={css.heading}>Templates</h3>}
      <div className={css.find}>
        <button type="button" className="cd-btn cd-btn-primary cd-btn-md" onClick={() => apply(surpriseCombo(design))}>Surprise me</button>
        <button type="button" className="cd-btn cd-btn-ghost cd-btn-md" onClick={() => set({ layout: "standard", look: "none", motion: "none", rules: [] })}>Plain</button>
      </div>
      <div className={css.templates} role="group" aria-label="Templates">
        {TEMPLATES.map((template) => (
          <button key={template.id} type="button" className={css.template} data-look={template.look} aria-pressed={same(template)} onClick={() => apply(template)}>
            <span className={css.templateSample} data-look={template.look} aria-hidden="true">Aa</span>
            <span className={css.packName}>{template.label}</span>
          </button>
        ))}
      </div>
      <SavedDesigns {...props} />
    </div>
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
      <button type="button" className="cd-btn cd-btn-secondary cd-btn-md" onClick={addHere}>Add a badge at the playhead</button>
      {design.badges.length === 0 && <p className={css.note}>It shows for 3 seconds in a corner. Change its words, time and corner below, or drag it on the video.</p>}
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
