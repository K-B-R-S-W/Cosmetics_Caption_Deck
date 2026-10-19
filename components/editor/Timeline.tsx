"use client";

import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

import { Button } from "@/components/ui/Button";
import type { CaptionCue } from "@/lib/captions";

export const TIMELINE_BASE_PIXELS_PER_SECOND = 48;
export const TIMELINE_AUTO_SCROLL_IDLE_MS = 1_500;
export const TIMELINE_MIN_ZOOM = 0.5;
export const TIMELINE_MAX_ZOOM = 8;

export type TimelineCueLayout = Readonly<{
  id: string;
  leftPx: number;
  widthPx: number;
}>;

export function timelinePixelsPerSecond(zoom: number): number {
  return TIMELINE_BASE_PIXELS_PER_SECOND * zoom;
}

export function layoutTimelineCues(
  cues: readonly CaptionCue[],
  zoom: number,
): TimelineCueLayout[] {
  const pixelsPerMs = timelinePixelsPerSecond(zoom) / 1_000;
  return cues.map((cue) => ({
    id: cue.id,
    leftPx: cue.startMs * pixelsPerMs,
    widthPx: (cue.endMs - cue.startMs) * pixelsPerMs,
  }));
}

export function timelineTickIntervalSeconds(zoom: number): number {
  const pixelsPerSecond = timelinePixelsPerSecond(zoom);
  for (const interval of [1, 2, 5, 10, 15, 30, 60]) {
    if (interval * pixelsPerSecond >= 72) return interval;
  }
  return 60;
}

export function timelineTicks(durationMs: number, zoom: number): number[] {
  const intervalMs = timelineTickIntervalSeconds(zoom) * 1_000;
  const ticks: number[] = [];
  for (let time = 0; time <= durationMs; time += intervalMs) ticks.push(time);
  if (ticks.at(-1) !== durationMs) ticks.push(durationMs);
  return ticks;
}

export function formatTimelineTime(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.round(milliseconds / 1_000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function isAutoScrollAllowed(
  now: number,
  lastManualScrollAt: number,
  idleMs = TIMELINE_AUTO_SCROLL_IDLE_MS,
): boolean {
  return now - lastManualScrollAt >= idleMs;
}

type TimelineProps = Readonly<{
  cues: readonly CaptionCue[];
  durationMs: number;
  currentTimeMs: number;
  zoom: number;
  selectedCueId: string | null;
  canUndo: boolean;
  canRedo: boolean;
  onSeek: (timeMs: number) => void;
  onSelectCue: (cueId: string) => void;
  onZoomChange: (zoom: number) => void;
  onUndo: () => void;
  onRedo: () => void;
  onAdd: () => void;
  onDelete: () => void;
}>;

function CueBlock({
  cue,
  index,
  layout,
  selected,
  tabIndex,
  onActivate,
  onNavigate,
}: Readonly<{
  cue: CaptionCue;
  index: number;
  layout: TimelineCueLayout;
  selected: boolean;
  tabIndex: number;
  onActivate: () => void;
  onNavigate: (direction: -1 | 1) => void;
}>) {
  const ref = useRef<HTMLButtonElement>(null);
  const approximate = cue.words.some(
    (word) => word.timingSource === "approximate",
  );
  useEffect(() => {
    ref.current?.style.setProperty("--cd-cue-left", `${layout.leftPx}px`);
    ref.current?.style.setProperty("--cd-cue-width", `${layout.widthPx}px`);
  }, [layout.leftPx, layout.widthPx]);

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      onNavigate(event.key === "ArrowLeft" ? -1 : 1);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onActivate();
    }
  }

  return (
    <button
      ref={ref}
      type="button"
      className={`cd-timeline-cue${selected ? " cd-timeline-cue-selected" : ""}`}
      aria-label={`Caption ${index + 1}: ${cue.text}${approximate ? ", approximate timing" : ""}`}
      aria-pressed={selected}
      data-cue-id={cue.id}
      data-start-ms={cue.startMs}
      data-end-ms={cue.endMs}
      tabIndex={tabIndex}
      onClick={onActivate}
      onKeyDown={handleKeyDown}
    >
      <span className="cd-timeline-cue-number">#{index + 1}</span>
      <span className="cd-timeline-cue-text" aria-hidden="true">
        {cue.text}
      </span>
      {approximate && (
        <span className="cd-timeline-approx" aria-hidden="true">≈</span>
      )}
    </button>
  );
}

export function Timeline({
  cues,
  durationMs,
  currentTimeMs,
  zoom,
  selectedCueId,
  canUndo,
  canRedo,
  onSeek,
  onSelectCue,
  onZoomChange,
  onUndo,
  onRedo,
  onAdd,
  onDelete,
}: TimelineProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLButtonElement>(null);
  const lastManualScrollAt = useRef(Number.NEGATIVE_INFINITY);
  const [focusedCueId, setFocusedCueId] = useState<string | null>(null);
  const effectiveDurationMs = Math.max(
    durationMs,
    ...cues.map((cue) => cue.endMs),
    1_000,
  );
  const layouts = useMemo(
    () => layoutTimelineCues(cues, zoom),
    [cues, zoom],
  );
  const ticks = useMemo(
    () => timelineTicks(effectiveDurationMs, zoom),
    [effectiveDurationMs, zoom],
  );
  const pixelsPerMs = timelinePixelsPerSecond(zoom) / 1_000;

  useEffect(() => {
    contentRef.current?.style.setProperty(
      "--cd-timeline-width",
      `${effectiveDurationMs * pixelsPerMs}px`,
    );
  }, [effectiveDurationMs, pixelsPerMs]);

  useEffect(() => {
    playheadRef.current?.style.setProperty(
      "--cd-playhead-left",
      `${Math.max(0, Math.min(effectiveDurationMs, currentTimeMs)) * pixelsPerMs}px`,
    );
    const viewport = viewportRef.current;
    if (!viewport || !isAutoScrollAllowed(Date.now(), lastManualScrollAt.current)) {
      return;
    }
    const playheadX = currentTimeMs * pixelsPerMs;
    const margin = Math.min(120, viewport.clientWidth * 0.2);
    if (
      playheadX < viewport.scrollLeft + margin ||
      playheadX > viewport.scrollLeft + viewport.clientWidth - margin
    ) {
      viewport.scrollTo({
        left: Math.max(0, playheadX - viewport.clientWidth / 2),
        behavior: "auto",
      });
    }
  }, [currentTimeMs, effectiveDurationMs, pixelsPerMs]);

  const activeRovingId = selectedCueId ?? focusedCueId ?? cues[0]?.id ?? null;

  function activate(cue: CaptionCue) {
    setFocusedCueId(cue.id);
    onSelectCue(cue.id);
    onSeek(cue.startMs);
  }

  function navigate(index: number, direction: -1 | 1) {
    const target = cues[index + direction];
    if (!target) return;
    activate(target);
    requestAnimationFrame(() => {
      viewportRef.current
        ?.querySelector<HTMLElement>(`[data-cue-id="${CSS.escape(target.id)}"]`)
        ?.focus();
    });
  }

  function seekFromPointer(clientX: number) {
    const viewport = viewportRef.current;
    if (!viewport || durationMs <= 0) return;
    const bounds = viewport.getBoundingClientRect();
    const timeMs = (clientX - bounds.left + viewport.scrollLeft) / pixelsPerMs;
    onSeek(Math.max(0, Math.min(durationMs, timeMs)));
  }

  return (
    <section className="cd-timeline-shell" aria-label="Caption timeline">
      <div className="cd-timeline-toolbar">
        <span className="cd-timeline-meta">
          {cues.length} captions · {(durationMs / 1_000).toFixed(1)}s
        </span>
        <div className="cd-timeline-toolbar-actions">
          <Button size="sm" variant="secondary" onClick={onUndo} disabled={!canUndo}>
            Undo
          </Button>
          <Button size="sm" variant="secondary" onClick={onRedo} disabled={!canRedo}>
            Redo
          </Button>
          <Button
            size="sm"
            variant="secondary"
            aria-label="Zoom out timeline"
            disabled={zoom <= TIMELINE_MIN_ZOOM}
            onClick={() => onZoomChange(Math.max(TIMELINE_MIN_ZOOM, zoom / 1.25))}
          >
            −
          </Button>
          <output className="cd-timeline-zoom" aria-label="Timeline zoom">
            {Math.round(zoom * 100)}%
          </output>
          <Button
            size="sm"
            variant="secondary"
            aria-label="Zoom in timeline"
            disabled={zoom >= TIMELINE_MAX_ZOOM}
            onClick={() => onZoomChange(Math.min(TIMELINE_MAX_ZOOM, zoom * 1.25))}
          >
            +
          </Button>
          <Button size="sm" variant="secondary" onClick={onAdd} disabled={durationMs <= 0}>
            Add
          </Button>
          {selectedCueId && (
            <Button size="sm" variant="danger" onClick={onDelete}>
              Delete
            </Button>
          )}
        </div>
      </div>
      <div
        ref={viewportRef}
        className="cd-timeline-viewport"
        tabIndex={0}
        onWheel={() => { lastManualScrollAt.current = Date.now(); }}
        onPointerDown={() => { lastManualScrollAt.current = Date.now(); }}
        onKeyDown={() => { lastManualScrollAt.current = Date.now(); }}
        data-manual-scroll-idle-ms={TIMELINE_AUTO_SCROLL_IDLE_MS}
      >
        <div ref={contentRef} className="cd-timeline-content">
          <div className="cd-timeline-ruler" aria-hidden="true">
            {ticks.map((tick) => (
              <span
                key={tick}
                className="cd-timeline-tick"
                ref={(element) => {
                  element?.style.setProperty("--cd-tick-left", `${tick * pixelsPerMs}px`);
                }}
              >
                {formatTimelineTime(tick)}
              </span>
            ))}
          </div>
          <div className="cd-timeline-cue-lane">
            {cues.map((cue, index) => (
              <CueBlock
                key={cue.id}
                cue={cue}
                index={index}
                layout={layouts[index]}
                selected={selectedCueId === cue.id}
                tabIndex={activeRovingId === cue.id ? 0 : -1}
                onActivate={() => activate(cue)}
                onNavigate={(direction) => navigate(index, direction)}
              />
            ))}
          </div>
          <button
            ref={playheadRef}
            type="button"
            className="cd-timeline-playhead"
            aria-label={`Playhead at ${formatTimelineTime(currentTimeMs)}`}
            disabled={durationMs <= 0}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              seekFromPointer(event.clientX);
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                seekFromPointer(event.clientX);
              }
            }}
          >
            <span className="cd-timeline-playhead-handle" aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
}
