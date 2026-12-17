"use client";
import React from "react";
import styles from "./GeneratingCaptions.module.css";

export type GeneratingStep = 0 | 1 | 2;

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

const steps = [
  { title: "Preparing audio", detail: "Reading the video and uploading its sound" },
  { title: "Writing captions", detail: "Listening for Sinhala and English" },
  { title: "Timing each word", detail: "Matching every word to the moment it is said" },
];

export function GeneratingCaptions({
  transcriptionState,
  alignmentInProgress,
}: {
  transcriptionState: string;
  alignmentInProgress: boolean;
}) {
  const current = generatingStep(transcriptionState, alignmentInProgress);
  if (current === null) return null;
  return (
    // The editor already announces these states in its own live regions.
    <aside className={styles.card} aria-label="Caption progress" data-testid="generating-captions">
      <p className={styles.heading}>Generating captions</p>
      <ol className={styles.steps}>
        {steps.map((step, index) => {
          const state = index < current ? "done" : index === current ? "active" : "todo";
          return (
            <li key={step.title} className={styles.step} data-state={state}
              aria-current={state === "active" ? "step" : undefined}>
              <span className={styles.marker} aria-hidden="true">{state === "done" ? "✓" : index + 1}</span>
              <span className={styles.text}>
                <span className={styles.title}>{step.title}</span>
                {state === "active" && <span className={styles.detail}>{step.detail}</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}
