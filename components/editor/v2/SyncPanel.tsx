"use client";
import React, { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/Button";
import { planShift, type CaptionCommand, type CaptionCue } from "@/lib/captions";
import type { RangeTimingPreview } from "../RangeTimingPanel";
import styles from "./advanced.module.css";

export function describeShift(deltaMs: number): string {
  if (deltaMs === 0) return "No change";
  return `${(Math.abs(deltaMs) / 1_000).toFixed(2)} s ${deltaMs < 0 ? "earlier" : "later"}`;
}

/** Moves every caption earlier or later in one undoable edit. */
export function SyncPanel({
  cues,
  durationMs,
  onPreview,
  onApply,
}: Readonly<{
  cues: readonly CaptionCue[];
  durationMs: number;
  onPreview: (preview: RangeTimingPreview | null) => void;
  onApply: (command: CaptionCommand) => void;
}>) {
  const id = useId();
  const [deltaMs, setDeltaMs] = useState(0);
  useEffect(() => () => onPreview(null), [onPreview]);
  const plan = (delta: number) => {
    const cueIds = cues.map((cue) => cue.id);
    return {
      plan: planShift(cues, cueIds, delta, durationMs),
      command: { type: "shiftCues" as const, cueIds, deltaMs: delta },
    };
  };
  // The slider only offers shifts that keep every caption inside the video.
  const earliest = Math.max(-3000, -Math.min(...cues.map((cue) => cue.startMs)));
  const latest = Math.min(3000, Math.max(0, durationMs - Math.max(...cues.map((cue) => cue.endMs))));
  const change = (next: number) => {
    const delta = Math.min(latest, Math.max(earliest, next));
    setDeltaMs(delta);
    onPreview(delta === 0 || cues.length === 0 ? null : plan(delta));
  };
  const preview = deltaMs === 0 || cues.length === 0 ? null : plan(deltaMs);
  if (cues.length === 0) {
    return <p className="cd-panel-desc">Add or generate captions first, then you can move them all earlier or later here.</p>;
  }
  return (
    <div className={styles.sync}>
      <p className="cd-panel-desc">Captions appearing too early or too late? Move all of them together.</p>
      <label className="cd-visually-hidden" htmlFor={id}>Caption sync</label>
      <output className={styles.syncValue} htmlFor={id}>{describeShift(deltaMs)}</output>
      <input id={id} className="cd-panel-range" type="range" min={earliest} max={latest}
        value={deltaMs} disabled={earliest === latest} aria-valuetext={describeShift(deltaMs)}
        onChange={(event) => change(Number(event.target.value))} />
      <p className="cd-panel-desc">
        {earliest < 0
          ? `Can move up to ${(-earliest / 1_000).toFixed(2)} s earlier.`
          : "Can't move earlier: the first caption starts with the video."}
        {" "}
        {latest > 0
          ? `Can move up to ${(latest / 1_000).toFixed(2)} s later.`
          : "Can't move later: the last caption ends with the video."}
      </p>
      <div className={styles.syncNudges}>
        {[-100, -10, 10, 100].map((step) => (
          <Button key={step} size="sm" variant="secondary"
            disabled={step < 0 ? deltaMs <= earliest : deltaMs >= latest}
            onClick={() => change(deltaMs + step)}>
            {step > 0 ? `+${step}` : `−${-step}`} ms
          </Button>
        ))}
      </div>
      {preview?.plan.errors.map((error) => (
        <p key={`${error.code}-${error.cueId ?? "all"}`} className="cd-range-error" role="alert">{error.message}</p>
      ))}
      <div className={styles.syncActions}>
        <Button size="sm" variant="ghost" disabled={deltaMs === 0} onClick={() => change(0)}>Reset</Button>
        <Button size="sm" variant="primary" disabled={!preview || preview.plan.errors.length > 0}
          onClick={() => {
            if (!preview) return;
            onApply(preview.command);
            change(0);
          }}>Apply to all captions</Button>
      </div>
    </div>
  );
}
