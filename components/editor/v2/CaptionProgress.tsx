"use client";
import React, { useEffect, useState } from "react";
import styles from "./CaptionProgress.module.css";

export type GeneratingStep = 0 | 1 | 2;
export const STEP_COUNT = 3;

/** Which step is running, or null when nothing is being generated. */
export function generatingStep(
  transcriptionState: string,
  alignmentInProgress: boolean,
): GeneratingStep | null {
  if (transcriptionState === "uploading") return 0;
  if (["transcribing", "waiting", "retrying"].includes(transcriptionState)) return 1;
  if (alignmentInProgress) return 2;
  return null;
}

/** The words for the step that is running, kept short so the notification stays on one line. */
export function stepLabel(transcriptionState: string, step: GeneratingStep, exportUnlocked: boolean): string {
  if (step === 0) return "Preparing audio";
  if (step === 1) {
    if (transcriptionState === "waiting") return "Waiting for a slot";
    if (transcriptionState === "retrying") return "Trying again";
    return "Writing captions";
  }
  return exportUnlocked ? "Timing words, export is open" : "Timing each word";
}

export function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Counts from when the notification appeared; it stays mounted across steps. */
function Elapsed() {
  const [startedAt] = useState(() => Date.now());
  const [now, setNow] = useState(startedAt);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return <span className={styles.time} aria-hidden="true">{formatElapsed(now - startedAt)}</span>;
}

/** What the progress notification says: the step, a three-part bar and the time so far. */
export function CaptionProgressMessage({ step, label }: Readonly<{ step: GeneratingStep; label: string }>) {
  return (
    <span className={styles.row}>
      {/* Keyed so each new step slides in. */}
      <span key={label} className={styles.label}>{label}</span>
      <span className="cd-visually-hidden">{`, step ${step + 1} of ${STEP_COUNT}`}</span>
      <span className={styles.bar} aria-hidden="true">
        {Array.from({ length: STEP_COUNT }, (_, index) => (
          <span key={index} className={styles.segment}
            data-state={index < step ? "done" : index === step ? "active" : "todo"} />
        ))}
      </span>
      <Elapsed />
    </span>
  );
}
