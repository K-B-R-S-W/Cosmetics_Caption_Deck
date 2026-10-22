"use client";

import { useEffect, useRef } from "react";

import { Button } from "@/components/ui/Button";
import {
  CAPTION_HIGHLIGHT_COLORS,
  DEFAULT_HIGHLIGHT_SETTINGS,
  type CaptionCommand,
  type CaptionHighlightSettings,
  type ProjectDocument,
  type RegroupMode,
} from "@/lib/captions";
import { WordGroupingControl } from "./WordGroupingControl";

const SWATCHES = [
  ["Copper", CAPTION_HIGHLIGHT_COLORS.copper],
  ["White", CAPTION_HIGHLIGHT_COLORS.white],
  ["Green", CAPTION_HIGHLIGHT_COLORS.green],
  ["Orange", CAPTION_HIGHLIGHT_COLORS.orange],
  ["Cyan", CAPTION_HIGHLIGHT_COLORS.cyan],
  ["Gold", CAPTION_HIGHLIGHT_COLORS.gold],
] as const;

export function visibleCueHasApproximateTiming(
  document: ProjectDocument,
  currentTimeMs: number,
): boolean {
  const cue = document.cues.find((item) =>
    currentTimeMs >= item.startMs && currentTimeMs < item.endMs
  );
  return cue?.words.some((word) => word.timingSource === "approximate") ?? false;
}

export function DisplayInspector({
  document,
  dispatch,
  wordGrouping,
  onWordGroupingChange,
}: Readonly<{
  document: ProjectDocument;
  dispatch: (command: CaptionCommand) => void;
  wordGrouping: RegroupMode | null;
  onWordGroupingChange: (mode: RegroupMode) => void;
}>) {
  const interactionId = useRef<string | undefined>(undefined);
  const highlight = document.highlight;
  const update = (
    next: CaptionHighlightSettings,
    interaction = interactionId.current,
  ) => dispatch({ type: "setHighlight", highlight: next, interactionId: interaction });
  const updateBox = (
    changes: Partial<CaptionHighlightSettings["activeWordBox"]>,
    interaction = interactionId.current,
  ) => update({
    ...highlight,
    activeWordBox: { ...highlight.activeWordBox, ...changes },
  }, interaction);
  const sliderEvents = {
    onPointerDown: () => {
      interactionId.current = `highlight-${Date.now()}-${Math.random()}`;
    },
    onPointerUp: () => {
      interactionId.current = undefined;
    },
  };

  return (
    <div className="cd-panel-section cd-display-inspector">
      <label className="cd-checkbox-label">
        <input
          type="checkbox"
          checked={highlight.enabled}
          onChange={(event) => update({ ...highlight, enabled: event.target.checked }, undefined)}
        />
        <span>Highlight the active word</span>
      </label>

      <fieldset className="cd-highlight-mode">
        <legend className="cd-control-label">Highlight fill</legend>
        <label>
          <input type="radio" name="highlight-fill-mode" value="solid" checked readOnly />
          <span>Solid</span>
        </label>
        <label className="cd-disabled-choice">
          <input type="radio" name="highlight-fill-mode" value="gradient" disabled />
          <span>Gradient — after export parity</span>
        </label>
      </fieldset>

      <fieldset className="cd-highlight-swatches">
        <legend className="cd-control-label">Active-word text color</legend>
        {SWATCHES.map(([name, color]) => (
          <HighlightSwatch
            key={name}
            name={name}
            color={color}
            selected={highlight.activeWordTextColor === color}
            onSelect={() => update({ ...highlight, activeWordTextColor: color }, undefined)}
          />
        ))}
      </fieldset>

      <label className="cd-checkbox-label">
        <input
          type="checkbox"
          checked={highlight.activeWordBox.enabled}
          onChange={(event) => updateBox({ enabled: event.target.checked }, undefined)}
        />
        <span>Active-word box</span>
      </label>
      <ColorControl
        label="Box fill color"
        value={highlight.activeWordBox.fillColor}
        onChange={(fillColor) => updateBox({ fillColor }, undefined)}
      />
      <ColorControl
        label="Box text color"
        value={highlight.activeWordBox.textColor}
        onChange={(textColor) => updateBox({ textColor }, undefined)}
      />
      <RangeControl
        label="Box opacity"
        value={highlight.activeWordBox.opacity}
        min={0}
        max={1}
        step={0.05}
        events={sliderEvents}
        onChange={(opacity) => updateBox({ opacity })}
      />
      <RangeControl
        label="Box padding"
        value={highlight.activeWordBox.paddingEm}
        min={0}
        max={1}
        step={0.05}
        events={sliderEvents}
        onChange={(paddingEm) => updateBox({ paddingEm })}
      />
      <RangeControl
        label="Box corner radius"
        value={highlight.activeWordBox.radiusEm}
        min={0}
        max={1}
        step={0.05}
        events={sliderEvents}
        onChange={(radiusEm) => updateBox({ radiusEm })}
      />
      <Button
        size="sm"
        variant="secondary"
        onClick={() => dispatch({ type: "resetHighlight" })}
        disabled={JSON.stringify(highlight) === JSON.stringify(DEFAULT_HIGHLIGHT_SETTINGS)}
      >
        Reset highlight settings
      </Button>

      <WordGroupingControl
        value={wordGrouping}
        disabled={document.cues.length === 0}
        onChange={onWordGroupingChange}
      />
    </div>
  );
}

function HighlightSwatch({
  name,
  color,
  selected,
  onSelect,
}: Readonly<{
  name: string;
  color: string;
  selected: boolean;
  onSelect: () => void;
}>) {
  const swatchRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    swatchRef.current?.style.setProperty("--highlight-swatch", color);
  }, [color]);
  return (
    <button
      type="button"
      className="cd-highlight-swatch"
      aria-label={`${name} active-word color${selected ? ", selected" : ""}`}
      aria-pressed={selected}
      onClick={onSelect}
    >
      <span ref={swatchRef} className="cd-highlight-swatch-color" aria-hidden="true" />
      <span>{name}</span>
      <span className="cd-highlight-swatch-state" aria-hidden="true">
        {selected ? "✓" : ""}
      </span>
    </button>
  );
}

function ColorControl({ label, value, onChange }: Readonly<{
  label: string;
  value: string;
  onChange: (value: string) => void;
}>) {
  return (
    <label className="cd-control-group">
      <span className="cd-control-label">{label}</span>
      <input
        className="cd-style-color"
        type="color"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

function RangeControl({ label, value, min, max, step, events, onChange }: Readonly<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  events: { onPointerDown: () => void; onPointerUp: () => void };
  onChange: (value: number) => void;
}>) {
  return (
    <label className="cd-control-group">
      <span className="cd-control-label">{label}: {value}</span>
      <input
        className="cd-panel-range"
        type="range"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(event) => onChange(Number(event.target.value))}
        {...events}
      />
    </label>
  );
}
