"use client";

import React, {
  useEffect,
  useCallback,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { Button } from "@/components/ui/Button";
import { ModalDialog } from "@/components/ui/ModalDialog";
import {
  DEFAULT_WORD_TIMING,
  type CaptionCue,
  type CaptionWordTiming,
  type TimedWord,
  type WordTimingEdit,
} from "@/lib/captions";
import type { SilenceRegion, WaveformPeaks } from "@/lib/media/waveform";
import type { Filmstrip } from "@/lib/media/filmstrip";
import { FilmstripCanvas } from "./FilmstripCanvas";
import { silenceEdges } from "@/lib/media/waveform";
import { WaveformCanvas } from "./WaveformCanvas";
import { EditorMenu } from "./EditorMenu";
import { CaptionTimingEditor } from "./CaptionTimingEditor";
import { WordStrip, WORD_STRIP_MINIMUM_CHIP_WIDTH_PX } from "./WordStrip";
import {
  previewTimelineDrag,
  type TimelineDragMode,
} from "./timelineInteraction";

export const TIMELINE_BASE_PIXELS_PER_SECOND = 48;
export const TIMELINE_AUTO_SCROLL_IDLE_MS = 1_500;
export const TIMELINE_MIN_ZOOM = 0.5;
export const TIMELINE_MAX_ZOOM = 24;

export function captionEditingZoom(cue: CaptionCue, currentZoom: number): { zoom: number; limited: boolean } {
  const shortest = Math.min(...cue.words.map((word) => word.endMs - word.startMs));
  const required = WORD_STRIP_MINIMUM_CHIP_WIDTH_PX * 1_000 / (shortest * TIMELINE_BASE_PIXELS_PER_SECOND);
  // Round upward so floating-point arithmetic cannot leave a chip just below 44 px.
  return {
    zoom: Math.min(TIMELINE_MAX_ZOOM, Math.max(currentZoom, Math.ceil(required * 1_000) / 1_000)),
    limited: required > TIMELINE_MAX_ZOOM,
  };
}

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

export type PointerAnchoredZoom = Readonly<{
  zoom: number;
  scrollLeft: number;
}>;

export function calculatePointerAnchoredZoom(input: Readonly<{
  zoom: number;
  deltaY: number;
  pointerX: number;
  scrollLeft: number;
  viewportWidth: number;
  durationMs: number;
}>): PointerAnchoredZoom {
  const notchCount = -input.deltaY / 100;
  const zoom = Math.min(
    TIMELINE_MAX_ZOOM,
    Math.max(TIMELINE_MIN_ZOOM, input.zoom * (1.1 ** notchCount)),
  );
  const oldPixelsPerMs = timelinePixelsPerSecond(input.zoom) / 1_000;
  const newPixelsPerMs = timelinePixelsPerSecond(zoom) / 1_000;
  const anchorTimeMs = (input.scrollLeft + input.pointerX) / oldPixelsPerMs;
  const maximumScroll = Math.max(
    0,
    input.durationMs * newPixelsPerMs - input.viewportWidth,
  );
  return {
    zoom,
    scrollLeft: Math.min(
      maximumScroll,
      Math.max(0, anchorTimeMs * newPixelsPerMs - input.pointerX),
    ),
  };
}

type TimelineProps = Readonly<{
  cues: readonly CaptionCue[];
  durationMs: number;
  mediaAvailable?: boolean;
  currentTimeMs: number;
  zoom: number;
  selectedCueId: string | null;
  rangeIds?: readonly string[];
  previewCues?: readonly CaptionCue[] | null;
  isPickingRangeEnd?: boolean;
  onSeek: (timeMs: number) => void;
  onSelectCue: (cueId: string, extendRange?: boolean, seek?: boolean) => void;
  onRangeToEnd?: () => void;
  onStartRangeBetween?: () => void;
  onClearRange?: () => void;
  onZoomChange: (zoom: number) => void;
  onAdd: () => void;
  onDelete: () => void;
  onMoveCue: (cueId: string, deltaMs: number) => void;
  onResizeCue: (cueId: string, edge: "start" | "end", timeMs: number) => void;
  onNudgeCue: (cueId: string, deltaMs: number) => void;
  onSetCueTiming: (cueId: string, startMs: number, endMs: number) => string | null;
  onResetCueTiming: (cueId: string) => string | null;
  onSplitCue: (cueId: string) => void;
  onMergeCue: (cueId: string) => void;
  onDuplicateCue: (cueId: string) => void;
  onCopyCues?: () => void;
  onPasteCues?: () => void;
  canPaste?: boolean;
  wordTiming?: CaptionWordTiming;
  onPreviewWordTiming?: (cueId: string, words: readonly TimedWord[] | null) => void;
  onSetWordTiming?: (
    cueId: string,
    wordId: string,
    edit: WordTimingEdit,
    interactionId?: string,
  ) => string | null;
  onResetCueWordTimes?: (cueId: string) => void;
  waveformStatus?: "idle" | "loading" | "ready" | "error";
  waveformProgress?: number;
  waveformPeaks?: WaveformPeaks | null;
  filmstrip?: Filmstrip | null;
  silenceRegions?: readonly SilenceRegion[];
}>;

function CueBlock({
  cue,
  index,
  layout,
  selected,
  inRange,
  rangeActive,
  tabIndex,
  blocked,
  snapped,
  onActivate,
  onClickActivate,
  onExtendRange,
  onNavigate,
  onNudge,
  onSplit,
  onMerge,
  onDuplicate,
  onDelete,
  onDragStart,
}: Readonly<{
  cue: CaptionCue;
  index: number;
  layout: TimelineCueLayout;
  selected: boolean;
  inRange: boolean;
  rangeActive: boolean;
  tabIndex: number;
  blocked: boolean;
  snapped: boolean;
  onActivate: (extendRange?: boolean) => void;
  onClickActivate: (extendRange?: boolean) => void;
  onExtendRange: (direction: -1 | 1) => void;
  onNavigate: (direction: -1 | 1) => void;
  onNudge: (deltaMs: number) => void;
  onSplit: () => void;
  onMerge: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onDragStart: (mode: TimelineDragMode, event: ReactPointerEvent) => void;
}>) {
  const ref = useRef<HTMLDivElement>(null);
  const approximate = cue.words.some(
    (word) => word.timingSource === "approximate",
  );
  useEffect(() => {
    ref.current?.style.setProperty("--cd-cue-left", `${layout.leftPx}px`);
    ref.current?.style.setProperty("--cd-cue-width", `${layout.widthPx}px`);
  }, [layout.leftPx, layout.widthPx]);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      if (event.shiftKey && rangeActive) {
        onExtendRange(event.key === "ArrowLeft" ? -1 : 1);
      } else if (event.altKey) {
        onNavigate(event.key === "ArrowLeft" ? -1 : 1);
      } else {
        onNudge((event.key === "ArrowLeft" ? -30 : 30) * (event.shiftKey ? 10 : 1));
      }
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onActivate(event.shiftKey);
    } else if (event.key.toLowerCase() === "s") {
      event.preventDefault();
      onSplit();
    } else if (event.key.toLowerCase() === "m") {
      event.preventDefault();
      onMerge();
    } else if (event.key.toLowerCase() === "d") {
      event.preventDefault();
      onDuplicate();
    } else if (event.key === "Delete") {
      event.preventDefault();
      onDelete();
    }
  }

  return (
    <div
      ref={ref}
      role="button"
      className={`cd-timeline-cue${selected ? " cd-timeline-cue-selected" : ""}${inRange ? " cd-timeline-cue-range" : ""}${blocked ? " cd-timeline-cue-blocked" : ""}${snapped ? " cd-timeline-cue-snapped" : ""}`}
      aria-label={`Caption ${index + 1}: ${cue.text}${approximate ? ", approximate timing" : ""}${blocked ? ", at timing boundary" : ""}`}
      aria-pressed={selected || inRange}
      data-cue-id={cue.id}
      data-start-ms={cue.startMs}
      data-end-ms={cue.endMs}
      tabIndex={tabIndex}
      onClick={(event) => onClickActivate(event.shiftKey)}
      onKeyDown={handleKeyDown}
      onPointerDown={(event) => {
        if (event.shiftKey) {
          event.preventDefault();
          onActivate(true);
          return;
        }
        onDragStart("move", event);
      }}
    >
      <span
        className="cd-timeline-resize-handle cd-timeline-resize-start"
        role="separator"
        aria-label={`Resize start of caption ${index + 1}`}
        onPointerDown={(event) => {
          event.stopPropagation();
          onDragStart("resize-start", event);
        }}
      />
      <span className="cd-timeline-cue-number">#{index + 1}</span>
      <span className="cd-timeline-cue-text" aria-hidden="true">
        {cue.text}
      </span>
      {approximate && (
        <span className="cd-timeline-approx" aria-hidden="true">≈</span>
      )}
      <span
        className="cd-timeline-resize-handle cd-timeline-resize-end"
        role="separator"
        aria-label={`Resize end of caption ${index + 1}`}
        onPointerDown={(event) => {
          event.stopPropagation();
          onDragStart("resize-end", event);
        }}
      />
    </div>
  );
}

export function Timeline({
  cues,
  durationMs,
  mediaAvailable = true,
  currentTimeMs,
  zoom: documentZoom,
  selectedCueId,
  rangeIds = [],
  previewCues = null,
  isPickingRangeEnd = false,
  onSeek,
  onSelectCue,
  onRangeToEnd,
  onStartRangeBetween,
  onClearRange,
  onZoomChange: onDocumentZoomChange,
  onAdd,
  onDelete,
  onMoveCue,
  onResizeCue,
  onNudgeCue,
  onSetCueTiming,
  onResetCueTiming,
  onSplitCue,
  onMergeCue,
  onDuplicateCue,
  onCopyCues,
  onPasteCues,
  canPaste = false,
  wordTiming = DEFAULT_WORD_TIMING,
  onPreviewWordTiming = () => undefined,
  onSetWordTiming = () => null,
  onResetCueWordTimes = () => undefined,
  waveformStatus = "idle",
  waveformProgress = 0,
  waveformPeaks = null,
  filmstrip = null,
  silenceRegions = [],
}: TimelineProps) {
  const [captionZoom, setCaptionZoom] = useState<number | null>(null);
  const zoom = captionZoom ?? documentZoom;
  const [zoomNotice, setZoomNotice] = useState<{
    message: string;
    cueSignature: string;
    zoom: number;
    documentZoom: number;
  } | null>(null);
  const onZoomChange = useCallback((next: number) => {
    setZoomNotice(null);
    if (captionZoom !== null) setCaptionZoom(next);
    else onDocumentZoomChange(next);
  }, [captionZoom, onDocumentZoomChange]);
  const [previousCaptionView, setPreviousCaptionView] = useState<{ zoom: number; scrollLeft: number } | null>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLButtonElement>(null);
  const lastManualScrollAt = useRef(Number.NEGATIVE_INFINITY);
  const pendingZoomScrollLeft = useRef<number | null>(null);
  const [focusedCueId, setFocusedCueId] = useState<string | null>(null);
  const [viewportState, setViewportState] = useState({ scrollLeft: 0, width: 0 });
  const [helpOpen, setHelpOpen] = useState(false);
  const [drag, setDrag] = useState<Readonly<{
    cueId: string;
    mode: TimelineDragMode;
    originClientX: number;
    original: CaptionCue;
    preview: CaptionCue;
    blocked: boolean;
    snapped: boolean;
  }> | null>(null);
  const dragMoved = useRef(false);
  const suppressClickSeek = useRef(false);
  const effectiveDurationMs = Math.max(
    durationMs,
    ...cues.map((cue) => cue.endMs),
    1_000,
  );
  const displayCues = useMemo(
    () => drag
      ? cues.map((cue) => cue.id === drag.cueId ? drag.preview : cue)
      : previewCues ?? cues,
    [cues, drag, previewCues],
  );
  const selectedCue = cues.find((cue) => cue.id === selectedCueId);
  const cueSignature = JSON.stringify(selectedCue ? [
    selectedCue.id, selectedCue.text, selectedCue.startMs, selectedCue.endMs,
    selectedCue.words, wordTiming.offsetMs, wordTiming.speed,
  ] : null);
  const visibleZoomNotice = zoomNotice?.cueSignature === cueSignature
    && zoomNotice.zoom === zoom && zoomNotice.documentZoom === documentZoom
    ? zoomNotice.message : "";
  const layouts = useMemo(
    () => layoutTimelineCues(displayCues, zoom),
    [displayCues, zoom],
  );
  const originalLayouts = useMemo(
    () => layoutTimelineCues(cues, zoom),
    [cues, zoom],
  );
  const ticks = useMemo(
    () => timelineTicks(effectiveDurationMs, zoom),
    [effectiveDurationMs, zoom],
  );
  const pixelsPerMs = timelinePixelsPerSecond(zoom) / 1_000;
  const waveformSilenceEdges = useMemo(
    () => silenceEdges(silenceRegions),
    [silenceRegions],
  );

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const update = () => setViewportState({
      scrollLeft: viewport.scrollLeft,
      width: viewport.clientWidth,
    });
    update();
    const observer = typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(update);
    observer?.observe(viewport);
    if (!observer) window.addEventListener("resize", update);
    viewport.addEventListener("scroll", update, { passive: true });
    return () => {
      observer?.disconnect();
      if (!observer) window.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
  }, []);

  useEffect(() => {
    if (!drag) return;
    const handlePointerMove = (event: PointerEvent) => {
      const deltaPx = event.clientX - drag.originClientX;
      if (Math.abs(deltaPx) > 3) dragMoved.current = true;
      const preview = previewTimelineDrag({
        cues,
        cueId: drag.cueId,
        mode: drag.mode,
        deltaMs: deltaPx / pixelsPerMs,
        durationMs,
        zoom,
        playheadMs: currentTimeMs,
        silenceEdgesMs: waveformSilenceEdges,
      });
      if (preview) {
        setDrag((current) => current && ({
          ...current,
          preview: preview.cue,
          blocked: preview.blocked,
          snapped: preview.snapped,
        }));
      }
    };
    const handlePointerUp = () => {
      const wasDrag = dragMoved.current;
      if (drag.mode === "move") {
        onMoveCue(drag.cueId, drag.preview.startMs - drag.original.startMs);
      } else {
        onResizeCue(
          drag.cueId,
          drag.mode === "resize-start" ? "start" : "end",
          drag.mode === "resize-start" ? drag.preview.startMs : drag.preview.endMs,
        );
      }
      // pointerdown prevents the compatibility click, so a plain click (no
      // movement) has to activate here. Drags keep the playhead in place.
      if (!wasDrag) onSelectCue(drag.cueId);
      suppressClickSeek.current = wasDrag;
      dragMoved.current = false;
      setDrag(null);
    };
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        dragMoved.current = false;
        suppressClickSeek.current = false;
        setDrag(null);
      }
    };
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp, { once: true });
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [cues, currentTimeMs, drag, durationMs, onMoveCue, onResizeCue, onSelectCue, pixelsPerMs, waveformSilenceEdges, zoom]);

  useEffect(() => {
    contentRef.current?.style.setProperty(
      "--cd-timeline-width",
      `${effectiveDurationMs * pixelsPerMs}px`,
    );
  }, [effectiveDurationMs, pixelsPerMs]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || pendingZoomScrollLeft.current === null) return;
    viewport.scrollLeft = pendingZoomScrollLeft.current;
    pendingZoomScrollLeft.current = null;
  }, [zoom]);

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

  function activate(cue: CaptionCue, extendRange = false, seek = true) {
    setFocusedCueId(cue.id);
    if (extendRange) onSelectCue(cue.id, true);
    else onSelectCue(cue.id);
    if (seek && mediaAvailable) onSeek(cue.startMs);
  }

  function activateFromClick(cue: CaptionCue, extendRange: boolean) {
    const seek = !suppressClickSeek.current;
    suppressClickSeek.current = false;
    activate(cue, extendRange, seek);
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

  function extendRange(index: number, direction: -1 | 1) {
    const target = cues[index + direction];
    if (!target) return;
    setFocusedCueId(target.id);
    onSelectCue(target.id, true);
    requestAnimationFrame(() => {
      viewportRef.current
        ?.querySelector<HTMLElement>(`[data-cue-id="${CSS.escape(target.id)}"]`)
        ?.focus();
    });
  }

  function startDrag(cue: CaptionCue, mode: TimelineDragMode, event: ReactPointerEvent) {
    if (durationMs <= 0) return;
    event.preventDefault();
    dragMoved.current = false;
    suppressClickSeek.current = false;
    setFocusedCueId(cue.id);
    onSelectCue(cue.id, false, false);
    setDrag({
      cueId: cue.id,
      mode,
      originClientX: event.clientX,
      original: cue,
      preview: cue,
      blocked: false,
      snapped: false,
    });
  }

  const seekFromPointer = useCallback((clientX: number) => {
    const viewport = viewportRef.current;
    if (!viewport || durationMs <= 0) return;
    const bounds = viewport.getBoundingClientRect();
    const timeMs = (clientX - bounds.left + viewport.scrollLeft) / pixelsPerMs;
    onSeek(Math.max(0, Math.min(durationMs, timeMs)));
  }, [durationMs, onSeek, pixelsPerMs]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const handleWheel = (event: WheelEvent) => {
      if (drag) return;
      lastManualScrollAt.current = Date.now();
      const horizontalPan = !event.ctrlKey &&
        (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY));
      if (horizontalPan) {
        event.preventDefault();
        viewport.scrollLeft += event.shiftKey
          ? event.deltaX || event.deltaY
          : event.deltaX;
        return;
      }
      if (event.deltaY === 0) return;
      event.preventDefault();
      const bounds = viewport.getBoundingClientRect();
      const result = calculatePointerAnchoredZoom({
        zoom,
        deltaY: event.deltaY,
        pointerX: Math.min(bounds.width, Math.max(0, event.clientX - bounds.left)),
        scrollLeft: viewport.scrollLeft,
        viewportWidth: viewport.clientWidth,
        durationMs: effectiveDurationMs,
      });
      if (result.zoom !== zoom) {
        pendingZoomScrollLeft.current = result.scrollLeft;
        onZoomChange(result.zoom);
      }
    };
    viewport.addEventListener("wheel", handleWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", handleWheel);
  }, [drag, effectiveDurationMs, onZoomChange, zoom]);

  return (
    <section className="cd-timeline-shell" aria-label="Caption timeline">
      <div className="cd-timeline-toolbar">
        <span className="cd-timeline-meta">
          {cues.length} {cues.length === 1 ? "caption" : "captions"} · {(durationMs / 1_000).toFixed(1)}s
        </span>
        <div className="cd-timeline-toolbar-actions">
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
            <div className="cd-timeline-selection-actions" aria-label="Selected caption actions">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => onNudgeCue(selectedCueId, -30)}
              >
                −30 ms
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => onNudgeCue(selectedCueId, 30)}
              >
                +30 ms
              </Button>
              <Button size="sm" variant="secondary" onClick={() => onSplitCue(selectedCueId)}>
                Split
              </Button>
              <Button size="sm" variant="secondary" onClick={() => onMergeCue(selectedCueId)}>
                Merge next
              </Button>
              <Button size="sm" variant="secondary" onClick={() => onDuplicateCue(selectedCueId)}>
                Duplicate
              </Button>
              {onCopyCues && (
                <Button size="sm" variant="secondary" onClick={onCopyCues}>
                  Copy
                </Button>
              )}
              {onPasteCues && (
                <Button size="sm" variant="secondary" disabled={!canPaste} onClick={onPasteCues}>
                  Paste here
                </Button>
              )}
              <Button size="sm" variant="danger" onClick={onDelete}>
                Delete
              </Button>
              {selectedCue && (
                <CaptionTimingEditor
                  key={`${selectedCue.id}:${selectedCue.startMs}:${selectedCue.endMs}`}
                  cue={selectedCue}
                  onCommit={(startMs, endMs) =>
                    onSetCueTiming(selectedCueId, startMs, endMs)}
                  onReset={() => onResetCueTiming(selectedCueId)}
                />
              )}
            </div>
          )}
          <EditorMenu label="Timing tools">
          {selectedCueId && (
            <div className="cd-range-menu-actions" aria-label="Caption range selection">
              <Button role="menuitem" size="sm" variant="secondary" onClick={onRangeToEnd}>
                From this caption to the end
              </Button>
              <Button role="menuitemcheckbox" size="sm" variant="secondary" aria-checked={isPickingRangeEnd} onClick={onStartRangeBetween}>
                Between two captions
              </Button>
              {rangeIds.length > 0 && (
                <Button role="menuitem" size="sm" variant="ghost" onClick={onClearRange}>Clear range</Button>
              )}
            </div>
          )}
          <Button role="menuitem" size="sm" variant="secondary" onClick={() => setHelpOpen(true)}>
            Shortcuts
          </Button>
          </EditorMenu>
        </div>
      </div>
      <div
        ref={viewportRef}
        className="cd-timeline-viewport"
        tabIndex={0}
        onPointerDown={() => { lastManualScrollAt.current = Date.now(); }}
        onKeyDown={() => { lastManualScrollAt.current = Date.now(); }}
        data-manual-scroll-idle-ms={TIMELINE_AUTO_SCROLL_IDLE_MS}
        data-waveform-status={waveformStatus}
      >
        <div ref={contentRef} className="cd-timeline-content">
          <div
            className="cd-timeline-ruler"
            role="slider"
            tabIndex={mediaAvailable && durationMs > 0 ? 0 : -1}
            aria-label="Timeline seek"
            aria-valuemin={0}
            aria-valuemax={durationMs}
            aria-valuenow={Math.max(0, Math.min(durationMs, currentTimeMs))}
            aria-valuetext={formatTimelineTime(currentTimeMs)}
            aria-disabled={!mediaAvailable || durationMs <= 0}
            onPointerDown={(event) => {
              if (!mediaAvailable || durationMs <= 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              seekFromPointer(event.clientX);
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                seekFromPointer(event.clientX);
              }
            }}
            onKeyDown={(event) => {
              if (!mediaAvailable || durationMs <= 0 || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
              event.preventDefault();
              const direction = event.key === "ArrowLeft" ? -1 : 1;
              onSeek(Math.max(0, Math.min(durationMs, currentTimeMs + direction * (event.shiftKey ? 1_000 : 100))));
            }}
          >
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
          {waveformStatus === "loading" && (
            <div className="cd-waveform-status" role="status">
              Loading waveform… {Math.round(waveformProgress * 100)}%
            </div>
          )}
          {waveformStatus === "error" && (
            <div className="cd-waveform-status" role="status">
              Waveform unavailable. Caption editing still works.
            </div>
          )}
          {filmstrip && (
            <FilmstripCanvas
              strip={filmstrip}
              scrollLeftPx={viewportState.scrollLeft}
              viewportWidthPx={viewportState.width}
              pixelsPerMs={pixelsPerMs}
            />
          )}
          {waveformStatus === "ready" && waveformPeaks && (
            <WaveformCanvas
              peaks={waveformPeaks}
              silenceRegions={silenceRegions}
              scrollLeftPx={viewportState.scrollLeft}
              viewportWidthPx={viewportState.width}
              pixelsPerMs={pixelsPerMs}
            />
          )}
          <div className="cd-timeline-cue-lane">
            {previewCues && rangeIds.map((cueId) => {
              const index = cues.findIndex((cue) => cue.id === cueId);
              const cue = cues[index];
              const layout = originalLayouts[index];
              return cue && layout ? (
                <span
                  key={`ghost-${cue.id}`}
                  className="cd-timeline-cue-ghost"
                  aria-hidden="true"
                  ref={(element) => {
                    element?.style.setProperty("--cd-cue-left", `${layout.leftPx}px`);
                    element?.style.setProperty("--cd-cue-width", `${layout.widthPx}px`);
                  }}
                />
              ) : null;
            })}
            {displayCues.map((cue, index) => (
              <CueBlock
                key={cue.id}
                cue={cue}
                index={index}
                layout={layouts[index]}
                selected={selectedCueId === cue.id}
                inRange={rangeIds.includes(cue.id)}
                rangeActive={rangeIds.length > 0}
                tabIndex={activeRovingId === cue.id ? 0 : -1}
                blocked={Boolean(drag?.cueId === cue.id && drag.blocked)}
                snapped={Boolean(drag?.cueId === cue.id && drag.snapped)}
                onActivate={(extendRange) => activate(cue, extendRange)}
                onClickActivate={(extendRange) => activateFromClick(cue, Boolean(extendRange))}
                onExtendRange={(direction) => extendRange(index, direction)}
                onNavigate={(direction) => navigate(index, direction)}
                onNudge={(deltaMs) => onNudgeCue(cue.id, deltaMs)}
                onSplit={() => onSplitCue(cue.id)}
                onMerge={() => onMergeCue(cue.id)}
                onDuplicate={() => onDuplicateCue(cue.id)}
                onDelete={onDelete}
                onDragStart={(mode, event) => startDrag(cue, mode, event)}
              />
            ))}
          </div>
          <WordStrip
            cue={selectedCue ?? null}
            pixelsPerMs={pixelsPerMs}
            durationMs={durationMs}
            playheadMs={currentTimeMs}
            waveformPeaks={waveformPeaks}
            wordTiming={wordTiming}
            onSeek={time=>{if(mediaAvailable)onSeek(time);}}
            onPreview={onPreviewWordTiming}
            onCommit={onSetWordTiming}
            onReset={onResetCueWordTimes}
            onZoomToCaption={() => {
              if (!selectedCue || !viewportRef.current) return;
              const viewport = viewportRef.current;
              setPreviousCaptionView((previous) => previous ?? { zoom, scrollLeft: viewport.scrollLeft });
              const target = captionEditingZoom(selectedCue, zoom);
              const next = target.zoom;
              const scroll = Math.max(0, selectedCue.startMs * timelinePixelsPerSecond(next) / 1_000 - 32);
              lastManualScrollAt.current = Date.now();
              pendingZoomScrollLeft.current = scroll;
              setCaptionZoom(next);
              if (next === zoom) {
                viewport.scrollLeft = scroll;
                pendingZoomScrollLeft.current = null;
              }
              setZoomNotice({
                message: target.limited
                  ? "Maximum zoom reached. Some words are still too short to edit here."
                  : "Caption zoomed into view.",
                cueSignature, zoom: next, documentZoom,
              });
            }}
            onRestoreZoom={previousCaptionView ? () => {
              const previous = previousCaptionView;
              if (!previous || !viewportRef.current) return;
              lastManualScrollAt.current = Date.now();
              pendingZoomScrollLeft.current = previous.scrollLeft;
              setCaptionZoom(previous.zoom);
              if (previous.zoom === zoom) {
                viewportRef.current.scrollLeft = previous.scrollLeft;
                pendingZoomScrollLeft.current = null;
              }
              setPreviousCaptionView(null);
              setZoomNotice({
                message: "Previous zoom and scroll restored.",
                cueSignature, zoom: previous.zoom, documentZoom,
              });
            } : undefined}
            zoomNotice={visibleZoomNotice}
          />
          <button
            ref={playheadRef}
            type="button"
            className="cd-timeline-playhead"
            aria-label={`Playhead at ${formatTimelineTime(currentTimeMs)}`}
            disabled={!mediaAvailable || durationMs <= 0}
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
      <ModalDialog
        isOpen={helpOpen}
        onClose={() => setHelpOpen(false)}
        title="Timeline keyboard shortcuts"
      >
        <dl className="cd-shortcuts-list">
          <div><dt>Left / Right</dt><dd>Nudge 30 ms</dd></div>
          <div><dt>Shift + Left / Right</dt><dd>Nudge 300 ms</dd></div>
          <div><dt>Alt + Left / Right</dt><dd>Select adjacent caption</dd></div>
          <div><dt>S</dt><dd>Split at playhead</dd></div>
          <div><dt>M</dt><dd>Merge with next</dd></div>
          <div><dt>D</dt><dd>Duplicate</dd></div>
          <div><dt>Delete</dt><dd>Delete selected caption</dd></div>
          <div><dt>Escape</dt><dd>Cancel drag</dd></div>
          <div><dt>Word chip Left / Right</dt><dd>Move word 10 ms (Shift: 100 ms)</dd></div>
          <div><dt>Word boundary Left / Right</dt><dd>Resize or move shared boundary (Shift: one side)</dd></div>
          <div><dt>Word drag + Shift</dt><dd>Move only one side of a shared boundary</dd></div>
          <div><dt>Word drag + Alt</dt><dd>Temporarily disable snapping</dd></div>
          <div><dt>Ctrl/Cmd + Z</dt><dd>Undo</dd></div>
          <div><dt>Ctrl + Y or Ctrl/Cmd + Shift + Z</dt><dd>Redo</dd></div>
        </dl>
      </ModalDialog>
    </section>
  );
}
