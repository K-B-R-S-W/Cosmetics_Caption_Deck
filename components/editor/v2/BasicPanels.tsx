"use client";
import React, { useEffect, useRef, useState } from "react";
import { TemplatePreviewCanvas } from "@/components/editor/StyleInspector";
import {
  CAPTION_HIGHLIGHT_COLORS,
  resolveCaptionHighlight,
  type CaptionCommand,
  type ProjectDocument,
} from "@/lib/captions";
import {
  BUILTIN_CAPTION_TEMPLATES,
  CAPTION_TEMPLATE_SAMPLE,
  configurationFromTemplate,
} from "@/lib/captions/templates";
import { readThumbnail } from "@/lib/projects/projectThumbnails";
import styles from "./basic.module.css";
import { templateInUse } from "./templateInUse";

type PanelProps = Readonly<{
  document: ProjectDocument;
  dispatch: (command: CaptionCommand) => void;
}>;

const RECOMMENDED = 6;

/** Every built-in is ours, so the brand prefix on each card says nothing. */
function shortName(name: string): string {
  if (name === "None / CaptionDeck default") return "Default";
  return name.replace(/^CaptionDeck /u, "");
}

/** The last frame this browser kept of the video, as an image the previews can draw. Null until there is one. */
function useVideoFrame(accountId: string | undefined, projectId: string | undefined): HTMLImageElement | null {
  const [frame, setFrame] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!accountId || !projectId) return;
    let cancelled = false;
    let url: string | null = null;
    void readThumbnail(accountId, projectId).then((blob) => {
      if (cancelled || !blob) return;
      url = URL.createObjectURL(blob);
      const image = new Image();
      image.onload = () => { if (!cancelled) setFrame(image); };
      image.src = url;
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [accountId, projectId]);
  return frame;
}

export function StylePanel({ document, dispatch, accountId, projectId }: PanelProps & Readonly<{ accountId?: string; projectId?: string }>) {
  const [showAll, setShowAll] = useState(false);
  const frame = useVideoFrame(accountId, projectId);
  const inUse = templateInUse(document);
  const sample = document.cues[0]?.text || CAPTION_TEMPLATE_SAMPLE;
  const templates = showAll ? BUILTIN_CAPTION_TEMPLATES : BUILTIN_CAPTION_TEMPLATES.slice(0, RECOMMENDED);
  return (
    <div className={styles.stack}>
      <OwnStyleNotice document={document} dispatch={dispatch} />
      <ul className={styles.styleGrid}>
        {templates.map((template) => (
          <li key={template.id}>
            <button type="button" className={styles.styleCard}
              aria-pressed={inUse === template.id}
              aria-label={`Use ${shortName(template.name)} style`}
              onClick={() => dispatch({ type: "applyStyleConfiguration", configuration: configurationFromTemplate(template) })}>
              <TemplatePreviewCanvas animateWords halfSweepPreview={template.highlight.mode === "sweep"} backdrop={frame}
                configuration={template} sampleText={sample} label={`${shortName(template.name)} preview`} />
              <span className={styles.styleName}>
                {shortName(template.name)}
                <span className={styles.styleTick} aria-hidden="true">
                  <svg viewBox="0 0 16 16" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 8.5l3 3 6-7" /></svg>
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {BUILTIN_CAPTION_TEMPLATES.length > RECOMMENDED && (
        <button type="button" className={styles.quietButton} aria-expanded={showAll}
          onClick={() => setShowAll((value) => !value)}>
          {showAll ? "Show fewer" : `All styles (${BUILTIN_CAPTION_TEMPLATES.length})`}
        </button>
      )}
    </div>
  );
}

const SWATCHES = [
  ["Copper", CAPTION_HIGHLIGHT_COLORS.copper],
  ["White", CAPTION_HIGHLIGHT_COLORS.white],
  ["Green", CAPTION_HIGHLIGHT_COLORS.green],
  ["Orange", CAPTION_HIGHLIGHT_COLORS.orange],
  ["Cyan", CAPTION_HIGHLIGHT_COLORS.cyan],
  ["Gold", CAPTION_HIGHLIGHT_COLORS.gold],
] as const;

const PLACES = [
  { label: "Top", y: 0.2 },
  { label: "Middle", y: 0.5 },
  { label: "Bottom", y: 0.72 },
] as const;

export function CustomizePanel({ document, dispatch }: PanelProps) {
  const interactionId = useRef<string | undefined>(undefined);
  const style = document.globalStyle;
  const highlight = resolveCaptionHighlight(document, undefined);
  const highlightColor = highlight.mode === "sweep" ? highlight.sweptColor : highlight.activeWordTextColor;
  const setTextColor = (color: string) => dispatch({
    type: "setGlobalStylePatch",
    patch: {
      fillColor: color,
      fc: color,
      textFill: { ...style.textFill, mode: "solid" },
      // One colour means one colour: a style's per-language or first-word colour would win otherwise.
      sinhalaFillColor: null,
      englishFillColor: null,
      firstWordAccentColor: null,
    },
  });
  const setHighlightColor = (color: string) => dispatch({
    type: "setHighlight",
    highlight: highlight.mode === "sweep"
      ? { ...highlight, sweptColor: color }
      : { ...highlight, activeWordTextColor: color },
  });
  return (
    <div className={styles.stack}>
      <OwnStyleNotice document={document} dispatch={dispatch} />
      <fieldset className={styles.card}>
        <legend>Text colour</legend>
        <Swatches name="text colour" value={style.fillColor} onChange={setTextColor} />
      </fieldset>
      <fieldset className={styles.card}>
        <legend>Spoken word</legend>
        <label className={styles.switchRow}>
          <span>Highlight each word as it is said</span>
          <input type="checkbox" checked={highlight.mode !== "off"}
            onChange={(event) => dispatch({
              type: "setHighlight",
              highlight: { ...highlight, mode: event.target.checked ? "active-word" : "off" },
            })} />
        </label>
        {highlight.mode !== "off" && (
          <Swatches name="highlight colour" value={highlightColor} onChange={setHighlightColor} />
        )}
      </fieldset>
      <fieldset className={styles.card}>
        <legend>Position</legend>
        <div className={styles.places}>
          {PLACES.map((place) => (
            <button key={place.label} type="button"
              aria-pressed={document.position.x === 0.5 && document.position.y === place.y}
              onClick={() => dispatch({ type: "setPosition", position: { ...document.position, x: 0.5, y: place.y } })}>
              {place.label}
            </button>
          ))}
        </div>
        <p className={styles.hint}>Or drag the caption on the video.</p>
      </fieldset>
      <fieldset className={styles.card}>
        <legend>Size</legend>
        <div className={styles.sizeRow}>
          <input type="range" aria-label="Caption size" min={0.025} max={0.12} step={0.005}
            value={style.fontSize}
            onPointerDown={() => { interactionId.current = `basic-size-${Date.now()}`; }}
            onPointerUp={() => { interactionId.current = undefined; }}
            onChange={(event) => dispatch({
              type: "setGlobalStyleProperty",
              property: "fontSize",
              value: Number(event.target.value),
              interactionId: interactionId.current,
            })} />
          <output>{Math.round(style.fontSize * 1000) / 10}%</output>
        </div>
      </fieldset>
    </div>
  );
}

function Swatches({ name, value, onChange }: Readonly<{ name: string; value: string; onChange: (color: string) => void }>) {
  const current = value.toLowerCase();
  return (
    <div className={styles.swatches}>
      {SWATCHES.map(([label, color]) => (
        <Swatch key={label} color={color} label={`${label} ${name}`}
          selected={color.toLowerCase() === current} onSelect={() => onChange(color)} />
      ))}
      <label className={styles.customSwatch} title={`Custom ${name}`}>
        <span aria-hidden="true">+</span>
        <input type="color" aria-label={`Custom ${name}`} value={value}
          onChange={(event) => onChange(event.target.value)} />
      </label>
    </div>
  );
}

function Swatch({ color, label, selected, onSelect }: Readonly<{ color: string; label: string; selected: boolean; onSelect: () => void }>) {
  return (
    <button type="button" className={styles.swatch} aria-label={label} title={label}
      aria-pressed={selected} onClick={onSelect}
      ref={(element) => element?.style.setProperty("--swatch", color)} />
  );
}

/** Captions styled one by one in Advanced ignore what is set here, so say so. */
function OwnStyleNotice({ document, dispatch }: PanelProps) {
  const own = document.cues.filter((cue) =>
    cue.styleOverride || cue.highlightOverride || cue.positionOverride || cue.transitionOverride);
  if (own.length === 0) return null;
  const reset = () => dispatch({
    type: "batch",
    commands: own.flatMap((cue): CaptionCommand[] => [
      { type: "resetCueStyle", cueId: cue.id },
      { type: "resetCueHighlight", cueId: cue.id },
      { type: "resetCuePosition", cueId: cue.id },
      { type: "resetCueTransition", cueId: cue.id },
    ]),
  });
  return (
    <div className={styles.ownStyle}>
      <p>{own.length === 1 ? "1 caption has its own style" : `${own.length} captions have their own style`}, so changes here won&apos;t show on {own.length === 1 ? "it" : "them"}.</p>
      <button type="button" onClick={reset}>Make all the same</button>
    </div>
  );
}
