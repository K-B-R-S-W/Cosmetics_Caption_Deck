"use client";
import React from "react";
import { BATCHABLE_COMMANDS, type CaptionCommand } from "@/lib/captions/commands";
import type { CaptionCue, ProjectDocument } from "@/lib/captions";
import styles from "./advanced.module.css";

export type ApplyMode = "all" | "one" | "selected";

export type ApplyTarget = Readonly<{
  mode: ApplyMode;
  /** What the inspectors call the same choice. */
  scope: "global" | "selected";
  /** The captions an edit lands on. Empty in "all" mode. */
  ids: readonly string[];
  /** The caption whose current values the controls show. */
  primary: CaptionCue | undefined;
}>;

export function resolveApplyTarget(
  document: ProjectDocument,
  mode: ApplyMode,
  ticked: readonly string[],
): ApplyTarget {
  const current = document.cues.find((cue) => cue.id === document.selectedCueId);
  if (mode === "selected") {
    const cues = document.cues.filter((cue) => ticked.includes(cue.id));
    return {
      mode,
      scope: cues.length > 0 ? "selected" : "global",
      ids: cues.map((cue) => cue.id),
      primary: cues.find((cue) => cue.id === current?.id) ?? cues[0],
    };
  }
  if (mode === "one" && current) return { mode, scope: "selected", ids: [current.id], primary: current };
  return { mode: "all", scope: "global", ids: [], primary: undefined };
}

/** Repeats a per-caption appearance command over every targeted caption. */
export function commandForTarget(command: CaptionCommand, target: ApplyTarget): CaptionCommand {
  if (target.ids.length < 2 || !("cueId" in command) || !BATCHABLE_COMMANDS.has(command.type)) return command;
  return { type: "batch", commands: target.ids.map((cueId) => ({ ...command, cueId }) as CaptionCommand) };
}

function clock(ms: number) {
  const tenths = Math.floor(ms / 100);
  return `${Math.floor(tenths / 600)}:${String(Math.floor(tenths / 10) % 60).padStart(2, "0")}.${tenths % 10}`;
}

export function describeTarget(target: ApplyTarget, total: number): string {
  if (target.mode === "one" && target.primary) return `This one · ${clock(target.primary.startMs)} · ${target.primary.text}`;
  if (target.mode === "selected") {
    return target.ids.length === 0 ? "Tick the captions you want to change." : `${target.ids.length} of ${total} captions`;
  }
  return total === 1 ? "The only caption" : `All ${total} captions`;
}

export function ApplyTo({
  target,
  cues,
  onModeChange,
  onTickedChange,
}: Readonly<{
  target: ApplyTarget;
  cues: readonly CaptionCue[];
  onModeChange: (mode: ApplyMode) => void;
  onTickedChange: (ids: readonly string[]) => void;
}>) {
  const options: ReadonlyArray<Readonly<{ mode: ApplyMode; label: string }>> = [
    { mode: "all", label: "All" },
    { mode: "one", label: "This one" },
    { mode: "selected", label: target.mode === "selected" && target.ids.length > 0 ? `Selected ${target.ids.length}` : "Selected" },
  ];
  return (
    <div className={styles.applyTo}>
      <span className={styles.applyLabel} aria-hidden="true">Apply to</span>
      <div className={styles.applyOptions} role="radiogroup" aria-label="Apply to" data-mode={target.mode}>
        <span className={styles.applyThumb} aria-hidden="true" />
        {options.map((option) => (
          <label key={option.mode} data-checked={option.mode === target.mode}>
            <input type="radio" name="cd-apply-to" value={option.mode}
              checked={option.mode === target.mode}
              disabled={option.mode !== "all" && cues.length === 0}
              onChange={() => onModeChange(option.mode)} />
            {option.label}
          </label>
        ))}
      </div>
      <p className={styles.applyContext} role="status" title={target.primary?.text}>
        {describeTarget(target, cues.length)}
      </p>
      {target.mode === "selected" && (
        <div className={styles.applyPicker}>
          <div className={styles.applyPickerActions}>
            <button type="button" onClick={() => onTickedChange(cues.map((cue) => cue.id))}>Select all</button>
            <button type="button" disabled={target.ids.length === 0} onClick={() => onTickedChange([])}>Clear</button>
          </div>
          <ul>
            {cues.map((cue) => {
              const checked = target.ids.includes(cue.id);
              return (
                <li key={cue.id}>
                  <label data-checked={checked}>
                    <input type="checkbox" checked={checked}
                      onChange={() => onTickedChange(checked
                        ? target.ids.filter((id) => id !== cue.id)
                        : [...target.ids, cue.id])} />
                    <time>{clock(cue.startMs)}</time>
                    <span>{cue.text}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
