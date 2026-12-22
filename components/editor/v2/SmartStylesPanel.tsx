"use client";

import React, { useEffect, useRef, useState } from "react";
import css from "./SmartStylesPanel.module.css";
import { Block, BlockStack } from "./Block";
import type { CaptionCommand } from "@/lib/captions";
import type { ProjectDocument } from "@/lib/captions/document";
import {
  SMART_LEVELS, SMART_LEVEL_LABELS, SMART_PACKS, SMART_PACK_LOOKS, activeMarks, resolveSmartStyle,
  type SmartLevel, type SmartMark, type SmartPack, type SmartStyleSettings,
} from "@/lib/captions/smartStyle";

type Props = Readonly<{
  /** The captions of the layer being edited. */
  document: ProjectDocument;
  dispatch: (command: CaptionCommand) => void;
  projectId?: string;
  layerId: string;
  /** Basic mode: one switch, no lists. */
  basic?: boolean;
}>;

function useSmartStyles({ document, dispatch, projectId, layerId }: Props) {
  const settings = resolveSmartStyle(document.smartStyle);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const settingsRef = useRef(settings);
  useEffect(() => { settingsRef.current = settings; });
  const write = (next: SmartStyleSettings) =>
    dispatch({ type: "setProjectEffect", key: "smartStyle", value: next as unknown as Record<string, unknown> });
  const set = (patch: Partial<SmartStyleSettings>) => write({ ...settings, ...patch });

  /** Looks at this layer's captions. Marks of other layers stay as they are. */
  const find = async () => {
    if (!projectId || busy) return;
    setBusy(true); setError(null);
    try {
      const response = await fetch(`/api/projects/${projectId}/smart-styles`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ layerId }),
      });
      const body = await response.json().catch(() => null) as { marks?: SmartMark[]; error?: string } | null;
      if (!response.ok || !body?.marks) { setError(body?.error ?? "Could not look for big moments. Try again."); return; }
      const current = settingsRef.current;
      const here = new Set(document.cues.map((cue) => cue.id));
      const kept = current.marks.filter((mark) => !here.has(mark.cueId));
      const found = new Set(body.marks.map((mark) => mark.cueId));
      write({
        ...current,
        enabled: true,
        marks: [...kept, ...body.marks],
        off: current.off.filter((key) => !here.has(key.split(":")[0]) || !found.has(key.split(":")[0])),
      });
      if (body.marks.length === 0) setError("Nothing stood out in these captions.");
    } catch {
      setError("Could not look for big moments. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return { settings, busy, error, set, find };
}

export function SmartStylesPanel(props: Props) {
  const { settings, busy, error, set, find } = useSmartStyles(props);
  const marks = activeMarks(settings, props.document.cues, true);
  const hasMarks = settings.marks.some((mark) => props.document.cues.some((cue) => cue.id === mark.cueId));
  const toggle = (key: string) =>
    set({ off: settings.off.includes(key) ? settings.off.filter((item) => item !== key) : [...settings.off, key] });

  return (
    <BlockStack testId="smart-styles">
      <Block>
        <label className={css.switchRow}>
          <input type="checkbox" role="switch" checked={settings.enabled}
            onChange={(event) => set({ enabled: event.target.checked })} />
          <span>Highlight key words</span>
        </label>
        <p className="cd-block-desc">Makes the important words bigger and brighter.</p>
      </Block>
      <Block title="Style">
        <div className={css.packs} role="group" aria-label="Style pack">
          {SMART_PACKS.map((pack) => <PackCard key={pack} pack={pack} active={settings.pack === pack} onPick={() => set({ pack })} />)}
        </div>
      </Block>
      <Block title="Big moments" desc={!hasMarks && !error && !busy ? "Finds the words and lines that matter in this layer, then makes them stand out." : undefined}>
      <div className="cd-chip-row" role="group" aria-label="How many">
        {SMART_LEVELS.map((level: SmartLevel) => (
          <button key={level} type="button" className="cd-chip" aria-pressed={settings.level === level} onClick={() => set({ level })}>
            {SMART_LEVEL_LABELS[level]}
          </button>
        ))}
      </div>
      <div className={css.find}>
        <button type="button" className="cd-btn cd-btn-secondary cd-btn-md" disabled={busy || !props.projectId || props.document.cues.length === 0}
          onClick={() => void find()}>
          {busy ? "Looking…" : hasMarks ? "Find them again" : "Find them"}
        </button>
        {busy && <span className={css.spinner} aria-hidden="true" />}
      </div>
      {error && <p className={css.error} role="alert">{error}</p>}
      {marks.length > 0 && (
        <ul className={`${css.list} ${css.cardList}`} aria-label="Big moments">
          {marks.map((mark) => {
            const off = settings.off.includes(mark.key);
            return (
              <li key={mark.key} className={css.item} data-off={off}>
                <label>
                  <input type="checkbox" checked={!off} onChange={() => toggle(mark.key)} />
                  <span className={css.kind}>{mark.kind === "line" ? "Line" : "Word"}</span>
                  <span className={css.text}>{mark.text}</span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      </Block>
    </BlockStack>
  );
}

function PackCard({ pack, active, onPick }: Readonly<{ pack: SmartPack; active: boolean; onPick: () => void }>) {
  const look = SMART_PACK_LOOKS[pack];
  const ref = (el: HTMLElement | null) => {
    el?.style.setProperty("--pack-color", look.color);
    el?.style.setProperty("--pack-scale", String(look.wordScale));
  };
  return (
    <button type="button" className={css.pack} aria-pressed={active} onClick={onPick} title={look.blurb}>
      <span className={css.sample} ref={ref}>Your <span className={css.sampleWord}>words</span></span>
      <span className={css.packName}>{look.label}</span>
    </button>
  );
}

/** Basic mode: one press finds the moments and turns them on with the default pack. */
export function HighlightKeyWordsSwitch(props: Props) {
  const { settings, busy, error, set, find } = useSmartStyles(props);
  const found = settings.marks.length > 0;
  const onChange = (checked: boolean) => {
    if (!checked) { set({ enabled: false }); return; }
    if (found) set({ enabled: true });
    else void find();
  };
  return (
    <BlockStack testId="highlight-key-words">
      <Block>
        <label className={css.switchRow}>
          <input type="checkbox" role="switch" checked={settings.enabled} disabled={busy || !props.projectId || props.document.cues.length === 0}
            onChange={(event) => onChange(event.target.checked)} />
          <span>Highlight key words</span>
          {busy && <span className={css.spinner} aria-hidden="true" />}
        </label>
        <p className="cd-block-desc">Makes the important words bigger and brighter.</p>
        {error && <p className={css.error} role="alert">{error}</p>}
      </Block>
    </BlockStack>
  );
}

