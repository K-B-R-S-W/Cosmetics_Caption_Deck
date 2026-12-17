"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/Button";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import type { CaptionCommand } from "@/lib/captions/commands";
import {
  DEFAULT_CAPTION_POSITION,
  resolveCaptionPosition,
  type CaptionPosition,
  type ProjectDocument,
} from "@/lib/captions/document";

export type PositionScope = "global" | "selected";

type PositionInspectorProps = Readonly<{
  document: ProjectDocument;
  scope: PositionScope;
  onScopeChange: (scope: PositionScope) => void;
  dispatch: (command: CaptionCommand) => void;
  /** Offer a 3x3 grid instead of the three centred presets. */
  anchorGrid?: boolean;
}>;

const PRESETS = [
  { label: "Top", x: 0.5, y: 0.2 },
  { label: "Center", x: 0.5, y: 0.5 },
  { label: "Bottom", x: 0.5, y: 0.72 },
] as const;

const ANCHORS = [
  { label: "Top left", x: 0.3, y: 0.2 },
  { label: "Top", x: 0.5, y: 0.2 },
  { label: "Top right", x: 0.7, y: 0.2 },
  { label: "Center left", x: 0.3, y: 0.5 },
  { label: "Center", x: 0.5, y: 0.5 },
  { label: "Center right", x: 0.7, y: 0.5 },
  { label: "Bottom left", x: 0.3, y: 0.72 },
  { label: "Bottom", x: 0.5, y: 0.72 },
  { label: "Bottom right", x: 0.7, y: 0.72 },
] as const;

export function PositionInspector({
  document,
  scope,
  onScopeChange,
  dispatch,
  anchorGrid = false,
}: PositionInspectorProps) {
  const selectedCue = document.cues.find((cue) => cue.id === document.selectedCueId);
  const selectedAvailable = Boolean(selectedCue);
  const effectiveScope = scope === "selected" && selectedCue ? "selected" : "global";
  const position = effectiveScope === "selected"
    ? resolveCaptionPosition(document, selectedCue)
    : document.position;
  const [draftCoordinates, setDraftCoordinates] = useState<(
    Pick<CaptionPosition, "x" | "y"> & Readonly<{
      scope: PositionScope;
      cueId: string | null;
    }>
  ) | null>(null);
  const markerRef = useRef<HTMLSpanElement>(null);
  const activeDraft = draftCoordinates?.scope === effectiveScope &&
      draftCoordinates.cueId === (selectedCue?.id ?? null)
    ? draftCoordinates
    : null;
  const current = activeDraft ? { ...position, x: activeDraft.x, y: activeDraft.y } : position;

  useEffect(() => {
    markerRef.current?.style.setProperty("--position-x", `${current.x * 100}%`);
    markerRef.current?.style.setProperty("--position-y", `${current.y * 100}%`);
  }, [current.x, current.y]);

  const commit = (next = current) => {
    if (
      next.x !== position.x || next.y !== position.y ||
      next.clampToFrame !== position.clampToFrame ||
      next.snapToSafeZone !== position.snapToSafeZone
    ) {
      dispatch(effectiveScope === "selected" && selectedCue
        ? { type: "setCuePosition", cueId: selectedCue.id, position: next }
        : { type: "setPosition", position: next });
    }
    setDraftCoordinates(null);
  };

  const setCoordinate = (axis: "x" | "y", percent: number) => {
    setDraftCoordinates(() => ({
      x: activeDraft?.x ?? position.x,
      y: activeDraft?.y ?? position.y,
      scope: effectiveScope,
      cueId: selectedCue?.id ?? null,
      [axis]: percent / 100,
    }));
  };

  return (
    <div className="cd-panel-section cd-position-inspector">
      {!anchorGrid && <p className="cd-panel-desc">
        Place captions with normalized coordinates that match every output size.
      </p>}
      {!anchorGrid && <SegmentedControl
        options={[
          { value: "global", label: "Global" },
          { value: "selected", label: "Selected caption", disabled: !selectedAvailable },
        ]}
        value={effectiveScope}
        onChange={(nextScope) => {
          setDraftCoordinates(null);
          onScopeChange(nextScope);
        }}
        name="position-scope"
        size="sm"
        ariaLabel="Position scope"
      />}
      {!anchorGrid && effectiveScope === "selected" && selectedCue?.positionOverride && (
        <p className="cd-panel-desc" role="status">This caption has a position override.</p>
      )}
      <div className="cd-position-preview" aria-label="Caption placement preview">
        <span className="cd-position-safe-preview" aria-hidden="true" />
        <span ref={markerRef} className="cd-position-preview-caption">Caption</span>
      </div>
      {anchorGrid ? (
        <fieldset className="cd-position-anchors">
          <legend>Placement</legend>
          {ANCHORS.map((anchor) => (
            <button
              key={anchor.label}
              type="button"
              aria-label={anchor.label}
              title={anchor.label}
              aria-pressed={position.x === anchor.x && position.y === anchor.y}
              onClick={() => commit({ ...position, x: anchor.x, y: anchor.y })}
            >
              <span aria-hidden="true" />
            </button>
          ))}
        </fieldset>
      ) : (
        <fieldset className="cd-position-presets">
          <legend>Placement preset</legend>
          {PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="cd-position-preset"
              onClick={() => commit({ ...position, x: preset.x, y: preset.y })}
            >
              {preset.label}
            </button>
          ))}
        </fieldset>
      )}
      {(["x", "y"] as const).map((axis) => (
        <div className="cd-control-group" key={axis}>
          <label className="cd-control-label" htmlFor={`caption-position-${axis}`}>
            {axis.toUpperCase()} position
            <output htmlFor={`caption-position-${axis}`}>{Math.round(current[axis] * 100)}%</output>
          </label>
          <input
            id={`caption-position-${axis}`}
            type="range"
            min={0}
            max={100}
            value={Math.round(current[axis] * 100)}
            onChange={(event) => setCoordinate(axis, Number(event.target.value))}
            onPointerUp={() => commit()}
            onKeyUp={() => commit()}
            onBlur={() => commit()}
            className="cd-panel-range"
          />
        </div>
      ))}
      <label className="cd-position-toggle">
        <input
          type="checkbox"
          checked={position.clampToFrame}
          onChange={(event) => commit({ ...position, clampToFrame: event.target.checked })}
        />
        Keep the complete caption inside the frame
      </label>
      <label className="cd-position-toggle">
        <input
          type="checkbox"
          checked={position.snapToSafeZone}
          onChange={(event) => commit({ ...position, snapToSafeZone: event.target.checked })}
        />
        Snap near safe-zone boundaries
      </label>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => {
          if (effectiveScope === "selected" && selectedCue) {
            dispatch({ type: "resetCuePosition", cueId: selectedCue.id });
          } else {
            dispatch({ type: "setPosition", position: { ...DEFAULT_CAPTION_POSITION } });
          }
        }}
      >
        {anchorGrid ? "Reset position" : effectiveScope === "selected" ? "Reset to global" : "Reset global position"}
      </Button>
    </div>
  );
}
