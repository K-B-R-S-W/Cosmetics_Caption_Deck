"use client";

import React, { useRef } from "react";
import type { CaptionCommand } from "@/lib/captions";
import type { ProjectDocument } from "@/lib/captions/document";
import {
  GRADE_LOOKS, NEUTRAL_GRADE, gradeFromLook, isNeutralGrade, lookOf, resolveGrade, type GradeField,
} from "@/lib/captions/grade";
import {
  EXIT_EFFECTS, EXIT_LABELS, LOOP_EFFECTS, LOOP_LABELS, MOTION_LIMITS, resolveExit, resolveLoop,
} from "@/lib/captions/motion";
import { Block, BlockStack } from "./Block";

type Props = Readonly<{ document: ProjectDocument; dispatch: (command: CaptionCommand) => void }>;

/** One slider drag is one undo step: every move shares an id until the pointer is released. */
function useDragId() {
  const id = useRef<string | undefined>(undefined);
  return {
    current: () => id.current,
    events: {
      onPointerDown: () => { id.current = `drag-${Date.now()}-${Math.random()}`; },
      onPointerUp: () => { id.current = undefined; },
      onKeyUp: () => { id.current = undefined; },
    },
  };
}

function Chips<T extends string>({ label, value, options, labels, onChange }: Readonly<{
  label: string; value: T; options: readonly T[]; labels: Readonly<Record<T, string>>; onChange: (value: T) => void;
}>) {
  return (
    <div className="cd-chip-row" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option} type="button" className="cd-chip" aria-pressed={value === option} onClick={() => onChange(option)}>
          {labels[option]}
        </button>
      ))}
    </div>
  );
}

function Slide({ label, value, min, max, step, format, onChange, drag }: Readonly<{
  label: string; value: number; min: number; max: number; step: number; format: (value: number) => string;
  onChange: (value: number) => void; drag: ReturnType<typeof useDragId>;
}>) {
  return (
    <label className="cd-control-group">
      <span className="cd-control-label">{label}<span className="cd-range-colon">: </span><span className="cd-range-value">{format(value)}</span></span>
      <input className="cd-panel-range" type="range" value={value} min={min} max={max} step={step}
        onChange={(event) => onChange(Number(event.target.value))} {...drag.events} />
    </label>
  );
}

export function ExitPanel({ document, dispatch }: Props) {
  const exit = resolveExit(document.exitAnimation);
  const drag = useDragId();
  const set = (next: Partial<typeof exit>, interactionId?: string) =>
    dispatch({ type: "setProjectEffect", key: "exitAnimation", value: { ...exit, ...next }, interactionId });
  return (
    <BlockStack>
      <Block title="Exit" desc="How every caption leaves the screen.">
        <Chips label="Exit animation" value={exit.effect} options={EXIT_EFFECTS} labels={EXIT_LABELS} onChange={(effect) => set({ effect })} />
        {exit.effect !== "none" && (
          <Slide label="Duration" value={exit.durationMs} min={MOTION_LIMITS.exitMinMs} max={MOTION_LIMITS.exitMaxMs} step={50}
            format={(v) => `${(v / 1000).toFixed(2)}s`} onChange={(durationMs) => set({ durationMs }, drag.current())} drag={drag} />
        )}
      </Block>
    </BlockStack>
  );
}

export function LoopPanel({ document, dispatch }: Props) {
  const loop = resolveLoop(document.loopAnimation);
  const drag = useDragId();
  const set = (next: Partial<typeof loop>, interactionId?: string) =>
    dispatch({ type: "setProjectEffect", key: "loopAnimation", value: { ...loop, ...next }, interactionId });
  return (
    <BlockStack>
      <Block title="Loop" desc="A gentle motion that repeats the whole time a caption is on screen.">
        <Chips label="Loop animation" value={loop.effect} options={LOOP_EFFECTS} labels={LOOP_LABELS} onChange={(effect) => set({ effect })} />
        {loop.effect !== "none" && (
          <>
            <Slide label="Speed" value={loop.speed} min={MOTION_LIMITS.speedMin} max={MOTION_LIMITS.speedMax} step={0.1}
              format={(v) => `${v.toFixed(1)}×`} onChange={(speed) => set({ speed }, drag.current())} drag={drag} />
            <Slide label="Strength" value={loop.intensity} min={MOTION_LIMITS.intensityMin} max={MOTION_LIMITS.intensityMax} step={0.05}
              format={(v) => `${Math.round(v * 100)}%`} onChange={(intensity) => set({ intensity }, drag.current())} drag={drag} />
          </>
        )}
      </Block>
    </BlockStack>
  );
}

const FIELDS: ReadonlyArray<Readonly<{ field: GradeField; label: string; min: number }>> = [
  { field: "exposure", label: "Exposure", min: -1 },
  { field: "contrast", label: "Contrast", min: -1 },
  { field: "saturation", label: "Saturation", min: -1 },
  { field: "warmth", label: "Warmth", min: -1 },
];

export function GradePanel({ document, dispatch }: Props) {
  const grade = resolveGrade(document.grade);
  const drag = useDragId();
  const look = lookOf(grade);
  const set = (next: Partial<typeof grade>, interactionId?: string) => {
    const merged = { ...grade, ...next };
    dispatch({ type: "setProjectEffect", key: "grade", value: { ...merged, look: lookOf(merged) }, interactionId });
  };
  return (
    <BlockStack>
      <Block title="Look" desc="Changes the video picture, not the captions. It is part of the exported video.">
      <div className="cd-chip-row" role="group" aria-label="Looks">
        {GRADE_LOOKS.map((item) => (
          <button key={item.id} type="button" className="cd-chip" aria-pressed={look === item.id}
            onClick={() => dispatch({ type: "setProjectEffect", key: "grade", value: gradeFromLook(item.id) })}>
            {item.label}
          </button>
        ))}
      </div>
      </Block>
      <Block title="Adjust">
      {FIELDS.map(({ field, label, min }) => (
        <Slide key={field} label={label} value={grade[field]} min={min} max={1} step={0.05}
          format={(v) => (v > 0 ? `+${Math.round(v * 100)}` : `${Math.round(v * 100)}`)}
          onChange={(value) => set({ [field]: value }, drag.current())} drag={drag} />
      ))}
      <Slide label="Vignette" value={grade.vignette} min={0} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`}
        onChange={(vignette) => set({ vignette }, drag.current())} drag={drag} />
      </Block>
      <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" disabled={isNeutralGrade(grade) && !document.grade}
        onClick={() => dispatch({ type: "setProjectEffect", key: "grade", value: null })}>
        Reset grade
      </button>
    </BlockStack>
  );
}

export { NEUTRAL_GRADE };
