"use client";

import React, {
  useEffect,
  useLayoutEffect,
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
  // Close the ruler with the end time, unless it sits so near the last tick that the two labels would overlap.
  const last = ticks.at(-1) ?? 0;
  if (last !== durationMs && durationMs - last >= intervalMs * 0.6) ticks.push(durationMs);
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
  /** Caption layers. With two or more, the timeline shows a row for each. */
  layers?: TimelineLayers;
  /** New UI: no row of caption buttons. Those actions live on keys and the caption's right-click menu. */
  compact?: boolean;
  /** Player controls shown in the toolbar row (advanced editor). */
  transport?: React.ReactNode;
}>;

export type TimelineLayerRow = Readonly<{ id: string; name: string; hidden: boolean; cues: readonly CaptionCue[] }>;
export type TimelineLayers = Readonly<{
  /** In drawing order, back first. They are shown front first, like SinCap. */
  rows: readonly TimelineLayerRow[];
  activeId: string;
  max: number;
  onSelectLayer: (layerId: string) => void;
  onSelectLayerCue: (layerId: string, cueId: string) => void;
  onToggleHidden: (layerId: string, hidden: boolean) => void;
  onRename: (layerId: string, name: string) => void;
  onDelete: (layerId: string) => void;
  onAddLayer: () => void;
  onFlatten: () => void;
  onMoveCueToLayer: (cueId: string, layerId: string) => void;
  notice?: string | null;
}>;

const LAYER_LANE_PX = 40;

function EyeIcon({ off }: Readonly<{ off: boolean }>) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
      {off && <path d="M4 20 20 4" />}
    </svg>
  );
}

/** Right-click menu for a caption. Everything the old button row did lives here or on a key. */
function CueContextMenu(props: Readonly<{
  x: number;
  y: number;
  cue: CaptionCue;
  canPaste: boolean;
  canCopy: boolean;
  canLayerUp: boolean;
  canLayerDown: boolean;
  rangeActive: boolean;
  isPickingRangeEnd: boolean;
  onClose: () => void;
  onSplit: () => void;
  onMerge: () => void;
  onDuplicate: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onLayerUp: () => void;
  onLayerDown: () => void;
  onRangeToEnd: () => void;
  onStartRangeBetween: () => void;
  onClearRange: () => void;
  onDelete: () => void;
  onSetTiming: (startMs: number, endMs: number) => string | null;
  onResetTiming: () => string | null;
}>) {
  const ref = useRef<HTMLDivElement>(null);
  const [timing, setTiming] = useState(false);
  const { onClose } = props;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty("--cd-menu-x", `${Math.max(8, Math.min(props.x, window.innerWidth - rect.width - 8))}px`);
    el.style.setProperty("--cd-menu-y", `${Math.max(8, Math.min(props.y, window.innerHeight - rect.height - 8))}px`);
  }, [props.x, props.y, timing]);
  useEffect(() => {
    const away = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) onClose(); };
    const esc = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away, true); document.removeEventListener("keydown", esc); };
  }, [onClose]);
  const run = (action: () => void) => () => { onClose(); action(); };
  const item = (label: string, action: () => void, extra?: { disabled?: boolean; danger?: boolean }) => (
    <button type="button" role="menuitem" className={extra?.danger ? "cd-cue-menu-danger" : undefined}
      disabled={extra?.disabled} onClick={run(action)}>{label}</button>
  );
  return (
    <div ref={ref} className="cd-cue-menu" role="menu" aria-label="Caption actions">
      {item("Split at playhead", props.onSplit)}
      {item("Merge with next", props.onMerge)}
      {item("Duplicate", props.onDuplicate)}
      {props.canCopy && item("Copy", props.onCopy)}
      {props.canCopy && item("Paste here", props.onPaste, { disabled: !props.canPaste })}
      <hr />
      {(props.canLayerUp || props.canLayerDown) && (
        <>
          {item("Move to layer above", props.onLayerUp, { disabled: !props.canLayerUp })}
          {item("Move to layer below", props.onLayerDown, { disabled: !props.canLayerDown })}
          <hr />
        </>
      )}
      {timing
        ? (
          <div className="cd-cue-menu-timing">
            <CaptionTimingEditor
              key={`${props.cue.id}:${props.cue.startMs}:${props.cue.endMs}`}
              cue={props.cue}
              onCommit={props.onSetTiming}
              onReset={props.onResetTiming}
            />
          </div>
        )
        : <button type="button" role="menuitem" onClick={() => setTiming(true)}>Set exact time…</button>}
      {item("From here to the end", props.onRangeToEnd)}
      {item("Between two captions", props.onStartRangeBetween)}
      {props.rangeActive && item("Clear range", props.onClearRange)}
      <hr />
      {item("Delete", props.onDelete, { danger: true })}
    </div>
  );
}

/** A caption on a layer that is not being edited. Clicking it switches to that layer. */
function OtherLayerCue({ cue, pixelsPerMs, layerName, onPick }: Readonly<{
  cue: CaptionCue;
  pixelsPerMs: number;
  layerName: string;
  onPick: () => void;
}>) {
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    ref.current?.style.setProperty("--cd-cue-left", `${cue.startMs * pixelsPerMs}px`);
    ref.current?.style.setProperty("--cd-cue-width", `${(cue.endMs - cue.startMs) * pixelsPerMs}px`);
  }, [cue.endMs, cue.startMs, pixelsPerMs]);
  return (
    <button ref={ref} type="button" className="cd-timeline-cue cd-timeline-cue-other"
      aria-label={`${layerName}: ${cue.text}`} data-cue-id={cue.id} onClick={onPick}
      onContextMenu={(event) => { event.preventDefault(); onPick(); }}>
      <span className="cd-timeline-cue-text">{cue.text}</span>
    </button>
  );
}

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
  onLayerMove,
  onContextMenu,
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
  onLayerMove?: (direction: -1 | 1) => void;
  onContextMenu?: (x: number, y: number) => void;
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
    if ((event.key === "ArrowUp" || event.key === "ArrowDown") && event.altKey && event.shiftKey) {
      event.preventDefault();
      onLayerMove?.(event.key === "ArrowUp" ? -1 : 1);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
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
      onContextMenu={onContextMenu ? (event) => { event.preventDefault(); onContextMenu(event.clientX, event.clientY); } : undefined}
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
  layers,
  compact = false,
  transport,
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
    originClientY: number;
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
  // Layer rows, front layer on top. With one layer the timeline looks exactly as it always did.
  const multi = Boolean(layers && layers.rows.length > 1);
  const laneRows = useMemo(() => [...(layers?.rows ?? [])].reverse(), [layers?.rows]);
  const activeLane = laneRows.findIndex((row) => row.id === layers?.activeId);
  const [layerMenu, setLayerMenu] = useState<string | null>(null);
  const [cueMenu, setCueMenu] = useState<{ cueId: string; x: number; y: number } | null>(null);
  const moveSelectedLayer = (direction: -1 | 1) => {
    if (!layers || !selectedCueId) return;
    const target = laneRows[activeLane + direction];
    if (target) layers.onMoveCueToLayer(selectedCueId, target.id);
  };
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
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
      if (multi && Math.abs(event.clientY - drag.originClientY) > LAYER_LANE_PX / 2) dragMoved.current = true;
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
    const handlePointerUp = (upEvent: PointerEvent) => {
      const wasDrag = dragMoved.current;
      const laneShift = multi && drag.mode === "move"
        ? Math.round((upEvent.clientY - drag.originClientY) / LAYER_LANE_PX)
        : 0;
      const targetLane = laneRows[activeLane + laneShift];
      if (laneShift !== 0 && targetLane && layers && targetLane.id !== layers.activeId) {
        // Dragged onto another row: the caption changes layer and keeps its time.
        layers.onMoveCueToLayer(drag.cueId, targetLane.id);
      } else if (drag.mode === "move") {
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
  }, [activeLane, cues, currentTimeMs, drag, durationMs, laneRows, layers, multi, onMoveCue, onResizeCue, onSelectCue, pixelsPerMs, waveformSilenceEdges, zoom]);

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
      originClientY: event.clientY,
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
      <div className="cd-timeline-toolbar" data-merged={transport ? "true" : undefined}>
        <span className="cd-timeline-meta">
          {cues.length} {cues.length === 1 ? "caption" : "captions"} · {(durationMs / 1_000).toFixed(1)}s
        </span>
        {transport}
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
          {!compact && selectedCueId && (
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
              {multi && layers && (
                <>
                  <Button size="sm" variant="secondary" disabled={activeLane <= 0}
                    onClick={() => layers.onMoveCueToLayer(selectedCueId, laneRows[activeLane - 1].id)}>
                    Layer up
                  </Button>
                  <Button size="sm" variant="secondary" disabled={activeLane < 0 || activeLane >= laneRows.length - 1}
                    onClick={() => layers.onMoveCueToLayer(selectedCueId, laneRows[activeLane + 1].id)}>
                    Layer down
                  </Button>
                </>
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
          {layers && !multi && (
            <Button size="sm" variant="secondary" disabled={layers.rows.length >= layers.max} onClick={layers.onAddLayer}>+ Layer</Button>
          )}
          {compact && (
            <Button size="sm" variant="secondary" aria-label="Timeline keyboard shortcuts" onClick={() => setHelpOpen(true)}>
              ⓘ
            </Button>
          )}
          {!compact && <EditorMenu label="Timing tools">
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
          </EditorMenu>}
        </div>
      </div>
      <div className="cd-timeline-body" data-layers={multi ? laneRows.length : undefined}>
      {multi && layers && (
        <div className="cd-timeline-gutter" role="group" aria-label="Layers">
          <div className="cd-timeline-gutter-media" aria-hidden="true">Video</div>
          {laneRows.map((row, lane) => (
            <div key={row.id} className="cd-timeline-gutter-row" data-active={row.id === layers.activeId} data-lane={lane}>
              <button type="button" className="cd-layer-eye" aria-pressed={!row.hidden}
                aria-label={row.hidden ? `Show ${row.name}` : `Hide ${row.name}`}
                onClick={() => layers.onToggleHidden(row.id, !row.hidden)}>
                <EyeIcon off={row.hidden} />
              </button>
              {renaming === row.id
                ? (
                  <input className="cd-layer-rename" aria-label="Layer name" defaultValue={row.name} maxLength={40}
                    ref={(el) => { el?.focus(); el?.select(); }}
                    onBlur={(event) => { const name = event.target.value; setRenaming(null); if (name.trim() && name.trim() !== row.name) layers.onRename(row.id, name); }}
                    onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") setRenaming(null); }} />
                )
                : (
                  <button type="button" className="cd-layer-name" aria-pressed={row.id === layers.activeId} title={row.name}
                    onClick={() => layers.onSelectLayer(row.id)}>
                    {row.name}
                  </button>
                )}
              <span className="cd-layer-menu-wrap">
                <button type="button" className="cd-layer-more" aria-label={`${row.name} options`} aria-expanded={layerMenu === row.id}
                  onClick={() => { setConfirmDeleteId(null); setLayerMenu(layerMenu === row.id ? null : row.id); }}>
                  ⋯
                </button>
                {layerMenu === row.id && (
                  <div className="cd-layer-menu" role="menu">
                    <button type="button" role="menuitem" onClick={() => { setLayerMenu(null); setRenaming(row.id); }}>Rename</button>
                    {row.id !== "base" && (confirmDeleteId === row.id
                      ? (
                        <button type="button" role="menuitem" className="cd-layer-danger"
                          onClick={() => { setLayerMenu(null); setConfirmDeleteId(null); layers.onDelete(row.id); }}>
                          {row.cues.length > 0 ? `Delete with ${row.cues.length} captions?` : "Delete empty layer?"}
                        </button>
                      )
                      : <button type="button" role="menuitem" className="cd-layer-danger" onClick={() => setConfirmDeleteId(row.id)}>Delete layer</button>)}
                  </div>
                )}
              </span>
            </div>
          ))}
          <div className="cd-timeline-gutter-actions">
            <Button size="sm" variant="secondary" disabled={layers.rows.length >= layers.max} onClick={layers.onAddLayer}>+ Layer</Button>
            <Button size="sm" variant="secondary" onClick={layers.onFlatten}>Flatten</Button>
            <span className="cd-timeline-layers-count">{layers.rows.length}/{layers.max} layers</span>
            {layers.notice && <span className="cd-timeline-layers-notice" role="status">{layers.notice}</span>}
          </div>
        </div>
      )}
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
          <div className="cd-timeline-cue-lane" data-lane={multi ? activeLane : undefined} data-hidden={multi && laneRows[activeLane]?.hidden ? "true" : undefined}>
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
                onLayerMove={multi ? moveSelectedLayer : undefined}
                onContextMenu={compact ? (x, y) => { onSelectCue(cue.id); setCueMenu({ cueId: cue.id, x, y }); } : undefined}
                onDragStart={(mode, event) => startDrag(cue, mode, event)}
              />
            ))}
          </div>
          {multi && layers && laneRows.map((row, lane) => row.id === layers.activeId ? null : (
            <div key={row.id} className="cd-timeline-cue-lane" data-lane={lane} data-other="true" data-hidden={row.hidden ? "true" : undefined}>
              {row.cues.map((cue) => (
                <OtherLayerCue key={cue.id} cue={cue} pixelsPerMs={pixelsPerMs} layerName={row.name}
                  onPick={() => layers.onSelectLayerCue(row.id, cue.id)} />
              ))}
            </div>
          ))}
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
      </div>
      {compact && cueMenu && selectedCue && selectedCue.id === cueMenu.cueId && (
        <CueContextMenu
          x={cueMenu.x}
          y={cueMenu.y}
          cue={selectedCue}
          canPaste={canPaste}
          canCopy={Boolean(onCopyCues)}
          canLayerUp={multi && activeLane > 0}
          canLayerDown={multi && activeLane >= 0 && activeLane < laneRows.length - 1}
          rangeActive={rangeIds.length > 0}
          isPickingRangeEnd={isPickingRangeEnd}
          onClose={() => setCueMenu(null)}
          onSplit={() => onSplitCue(selectedCue.id)}
          onMerge={() => onMergeCue(selectedCue.id)}
          onDuplicate={() => onDuplicateCue(selectedCue.id)}
          onCopy={() => onCopyCues?.()}
          onPaste={() => onPasteCues?.()}
          onLayerUp={() => moveSelectedLayer(-1)}
          onLayerDown={() => moveSelectedLayer(1)}
          onRangeToEnd={() => onRangeToEnd?.()}
          onStartRangeBetween={() => onStartRangeBetween?.()}
          onClearRange={() => onClearRange?.()}
          onDelete={onDelete}
          onSetTiming={(startMs, endMs) => onSetCueTiming(selectedCue.id, startMs, endMs)}
          onResetTiming={() => onResetCueTiming(selectedCue.id)}
        />
      )}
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
