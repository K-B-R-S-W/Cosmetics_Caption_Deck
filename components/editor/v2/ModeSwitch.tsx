"use client";
import React from "react";
import { setEditorMode, type EditorMode } from "./editorMode";
import styles from "./basic.module.css";

const options = [
  { value: "basic", label: "Basic" },
  { value: "advanced", label: "Advanced" },
] as const;

export function ModeSwitch({ mode }: Readonly<{ mode: EditorMode }>) {
  return (
    <div className={styles.modeSwitch} role="group" aria-label="Editor mode" data-mode={mode}>
      <span className={styles.modeThumb} aria-hidden="true" />
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={mode === option.value}
          onClick={() => setEditorMode(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}
