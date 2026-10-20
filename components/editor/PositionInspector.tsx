"use client";

import { useEffect, useRef, useState } from "react";

import type { CaptionCommand } from "@/lib/captions/commands";
import type { CaptionPosition } from "@/lib/captions/document";

type PositionInspectorProps = Readonly<{
  position: CaptionPosition;
  dispatch: (command: CaptionCommand) => void;
}>;

const PRESETS = [
  { label: "Top", x: 0.5, y: 0.2 },
  { label: "Center", x: 0.5, y: 0.5 },
  { label: "Bottom", x: 0.5, y: 0.72 },
] as const;

export function PositionInspector({ position, dispatch }: PositionInspectorProps) {
  const [draftCoordinates, setDraftCoordinates] = useState<Pick<
    CaptionPosition,
    "x" | "y"
  > | null>(null);
  const markerRef = useRef<HTMLSpanElement>(null);
  const current = draftCoordinates
    ? { ...position, ...draftCoordinates }
    : position;

  useEffect(() => {
    markerRef.current?.style.setProperty("--position-x", `${current.x * 100}%`);
    markerRef.current?.style.setProperty("--position-y", `${current.y * 100}%`);
  }, [current.x, current.y]);

  const commit = (next = current) => {
    if (next.x !== position.x || next.y !== position.y ||
      next.clampToFrame !== position.clampToFrame ||
      next.snapToSafeZone !== position.snapToSafeZone) {
      dispatch({ type: "setPosition", position: next });
    }
    setDraftCoordinates(null);
  };

  const setCoordinate = (axis: "x" | "y", percent: number) => {
    setDraftCoordinates((draft) => ({
      x: draft?.x ?? position.x,
      y: draft?.y ?? position.y,
      [axis]: percent / 100,
    }));
  };

  return (
    <div className="cd-panel-section cd-position-inspector">
      <p className="cd-panel-desc">
        Place captions with normalized coordinates that match every output size.
      </p>
      <div className="cd-position-preview" aria-label="Caption placement preview">
        <span className="cd-position-safe-preview" aria-hidden="true" />
        <span ref={markerRef} className="cd-position-preview-caption">
          Caption
        </span>
      </div>
      <fieldset className="cd-position-presets">
        <legend>Placement preset</legend>
        {PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            className="cd-position-preset"
            onClick={() => {
              const next = { ...position, x: preset.x, y: preset.y };
              commit(next);
            }}
          >
            {preset.label}
          </button>
        ))}
      </fieldset>
      {(["x", "y"] as const).map((axis) => (
        <div className="cd-control-group" key={axis}>
          <label className="cd-control-label" htmlFor={`caption-position-${axis}`}>
            {axis.toUpperCase()} position
            <output htmlFor={`caption-position-${axis}`}>
              {Math.round(current[axis] * 100)}%
            </output>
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
          onChange={(event) => {
            const next = { ...position, clampToFrame: event.target.checked };
            commit(next);
          }}
        />
        Keep the complete caption inside the frame
      </label>
      <label className="cd-position-toggle">
        <input
          type="checkbox"
          checked={position.snapToSafeZone}
          onChange={(event) => {
            const next = { ...position, snapToSafeZone: event.target.checked };
            commit(next);
          }}
        />
        Snap near safe-zone boundaries
      </label>
      <p className="cd-position-review-note">
        1:1 and 16:9 safe zones are proposed and pending owner approval.
      </p>
    </div>
  );
}
