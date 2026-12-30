"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { Button } from "@/components/ui/Button";
import {
  DEFAULT_WORD_TIMING,
  mapWordTimes,
  planWordEdit,
  type CaptionCue,
  type CaptionWordTiming,
  type TimedWord,
  type WordTimingEdit,
} from "@/lib/captions";
import { snapTimelineTime, type SnapSource } from "@/lib/captions/snapping";
import { deriveSpeechEdges } from "@/lib/media/snapEdges";
import type { WaveformPeaks } from "@/lib/media/waveform";

export const WORD_STRIP_MINIMUM_CHIP_WIDTH_PX = 44;
export const WORD_STRIP_SNAP_THRESHOLD_PX = 8;
export const WORD_STRIP_KEYBOARD_STEP_MS = 10;

export type WordChipLayout = Readonly<{
  id: string;
  leftPx: number;
  widthPx: number;
}>;

export function layoutWordChips(
  words: readonly TimedWord[],
  pixelsPerMs: number,
): WordChipLayout[] {
  return words.map((word) => ({
    id: word.id,
    leftPx: word.startMs * pixelsPerMs,
    widthPx: Math.max(0, (word.endMs - word.startMs) * pixelsPerMs),
  }));
}

export function wordStripNeedsMoreZoom(
  words: readonly TimedWord[],
  pixelsPerMs: number,
): boolean {
  return words.length > 0 && layoutWordChips(words, pixelsPerMs)
    .some((layout) => layout.widthPx < WORD_STRIP_MINIMUM_CHIP_WIDTH_PX);
}

export function formatWordTime(timeMs: number): string {
  return `${(timeMs / 1_000).toFixed(3)} seconds (${timeMs} ms)`;
}

type DragMode = "move" | "resize-start" | "resize-end" | "boundary-left" | "boundary-right";

type WordDrag = Readonly<{
  mode: DragMode;
  wordId: string;
  commitWordId: string;
  originClientX: number;
  originalCue: CaptionCue;
  edit: WordTimingEdit;
  words: readonly TimedWord[];
  blockedMessage: string | null;
  snappedSource: SnapSource | null;
  snappedTimeMs: number | null;
  moved: boolean;
  interactionId: string;
}>;

export type WordStripProps = Readonly<{
  cue: CaptionCue | null;
  pixelsPerMs: number;
  durationMs: number;
  playheadMs: number;
  waveformPeaks?: WaveformPeaks | null;
  wordTiming?: CaptionWordTiming;
  onSeek: (timeMs: number) => void;
  onPreview: (cueId: string, words: readonly TimedWord[] | null) => void;
  onCommit: (
    cueId: string,
    wordId: string,
    edit: WordTimingEdit,
    interactionId?: string,
  ) => string | null;
  onReset: (cueId: string) => void;
  onZoomToCaption?: () => void;
  onRestoreZoom?: () => void;
  zoomNotice?: string;
}>;

function interactionKey(
  cueId: string,
  wordId: string,
  part: string,
  sequence: number,
): string {
  return `word-strip:${cueId}:${wordId}:${part}:${sequence}`;
}

export function WordStrip({
  cue,
  pixelsPerMs,
  durationMs,
  playheadMs,
  waveformPeaks = null,
  wordTiming = DEFAULT_WORD_TIMING,
  onSeek,
  onPreview,
  onCommit,
  onReset,
  onZoomToCaption,
  onRestoreZoom,
  zoomNotice = "",
}: WordStripProps) {
  const [focusedWordId, setFocusedWordId] = useState<string | null>(null);
  const [drag, setDrag] = useState<WordDrag | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [blockedMessage, setBlockedMessage] = useState<string | null>(null);
  const dragRef = useRef<WordDrag | null>(null);
  const previewFrameRef = useRef<number | null>(null);
  const pendingPreviewRef = useRef<Readonly<{ cueId: string; words: readonly TimedWord[] }> | null>(null);
  const interactionSequenceRef = useRef(0);
  const keyboardInteractionRef = useRef<string | null>(null);
  const suppressClickRef = useRef(false);
  const zoomButtonRef = useRef<HTMLButtonElement>(null);
  const restoreZoomButtonRef = useRef<HTMLButtonElement>(null);
  const couldRestoreZoom = useRef(false);
  const canRestoreZoom = Boolean(onRestoreZoom);

  useEffect(() => {
    if (couldRestoreZoom.current === canRestoreZoom) return;
    couldRestoreZoom.current = canRestoreZoom;
    (canRestoreZoom ? restoreZoomButtonRef : zoomButtonRef).current?.focus();
  }, [canRestoreZoom]);

  useEffect(() => { dragRef.current = drag; }, [drag]);
  useEffect(() => () => {
    if (previewFrameRef.current !== null) cancelAnimationFrame(previewFrameRef.current);
  }, []);

  const displayedWords = useMemo(
    () => drag?.words ?? cue?.words ?? [],
    [cue?.words, drag?.words],
  );
  const layouts = useMemo(
    () => layoutWordChips(displayedWords, pixelsPerMs),
    [displayedWords, pixelsPerMs],
  );
  const needsMoreZoom = cue
    ? wordStripNeedsMoreZoom(cue.words, pixelsPerMs)
    : false;
  const speechEdgesMs = useMemo(
    () => waveformPeaks ? deriveSpeechEdges(waveformPeaks, waveformPeaks) : [],
    [waveformPeaks],
  );
  const timingAdjusted = wordTiming.offsetMs !== 0 || wordTiming.speed !== 1;
  const ghostWords = useMemo(
    () => cue && timingAdjusted
      ? mapWordTimes(cue.words, cue.startMs, cue.endMs, wordTiming).words
      : [],
    [cue, timingAdjusted, wordTiming],
  );
  const ghostLayouts = useMemo(
    () => layoutWordChips(ghostWords.map((word, index) => ({
      ...word,
      id: cue?.words[index]?.id ?? `ghost-${index}`,
      text: cue?.words[index]?.text ?? "",
      timingSource: cue?.words[index]?.timingSource ?? "approximate",
    })), pixelsPerMs),
    [cue, ghostWords, pixelsPerMs],
  );

  const queuePreview = useCallback((cueId: string, words: readonly TimedWord[]) => {
    pendingPreviewRef.current = { cueId, words };
    if (previewFrameRef.current !== null) return;
    previewFrameRef.current = requestAnimationFrame(() => {
      previewFrameRef.current = null;
      const pending = pendingPreviewRef.current;
      pendingPreviewRef.current = null;
      if (pending) onPreview(pending.cueId, pending.words);
    });
  }, [onPreview]);

  const clearPreview = useCallback((cueId: string) => {
    if (previewFrameRef.current !== null) {
      cancelAnimationFrame(previewFrameRef.current);
      previewFrameRef.current = null;
    }
    pendingPreviewRef.current = null;
    onPreview(cueId, null);
  }, [onPreview]);

  const calculateEdit = useCallback((
    active: WordDrag,
    clientX: number,
    altKey: boolean,
    shiftKey: boolean,
  ): WordDrag => {
    const wordIndex = active.originalCue.words.findIndex((word) => word.id === active.wordId);
    const word = active.originalCue.words[wordIndex];
    if (!word) return active;
    const deltaMs = Math.round((clientX - active.originClientX) / pixelsPerMs);
    let targetMs = active.mode === "resize-start" || active.mode === "boundary-left"
      ? word.startMs + deltaMs
      : active.mode === "move"
        ? word.startMs + deltaMs
        : word.endMs + deltaMs;
    let snappedSource: SnapSource | null = null;
    let snappedTimeMs: number | null = null;
    if (!altKey) {
      const neighborEdgesMs = [
        active.originalCue.startMs,
        active.originalCue.endMs,
        ...active.originalCue.words.flatMap((item) => [item.startMs, item.endMs]),
      ].filter((timeMs) => timeMs !== targetMs - deltaMs);
      const snapped = snapTimelineTime({
        timeMs: targetMs,
        zoom: pixelsPerMs * 1_000 / 48,
        thresholdPx: WORD_STRIP_SNAP_THRESHOLD_PX,
        playheadMs,
        neighborEdgesMs,
        durationMs,
        silenceEdgesMs: speechEdgesMs,
      });
      targetMs = snapped.timeMs;
      snappedSource = snapped.source;
      snappedTimeMs = snapped.snapped ? snapped.timeMs : null;
    }
    const edit: WordTimingEdit = active.mode === "move"
      ? { type: "move", deltaMs: targetMs - word.startMs }
      : active.mode === "resize-start"
        ? { type: "resize-start", timeMs: targetMs }
        : active.mode === "resize-end"
          ? { type: "resize-end", timeMs: targetMs }
          : active.mode === "boundary-left"
            ? {
              type: "boundary",
              timeMs: targetMs,
              single: shiftKey,
              side: "next",
            }
            : {
              type: "boundary",
              timeMs: targetMs,
              single: shiftKey,
              side: "previous",
            };
    const planWordId = active.mode === "boundary-left"
      ? active.originalCue.words[wordIndex - 1]?.id ?? active.wordId
      : active.wordId;
    const plan = planWordEdit(active.originalCue, planWordId, edit);
    const moved = active.mode === "move"
      ? targetMs !== word.startMs
      : active.mode === "resize-start" || active.mode === "boundary-left"
        ? targetMs !== word.startMs
        : targetMs !== word.endMs;
    return {
      ...active,
      commitWordId: planWordId,
      edit,
      words: plan.errors.length === 0 ? plan.words : active.originalCue.words,
      blockedMessage: plan.errors[0]?.message ?? null,
      snappedSource,
      snappedTimeMs,
      moved,
    };
  }, [durationMs, pixelsPerMs, playheadMs, speechEdgesMs]);

  useEffect(() => {
    if (!drag) return;
    const handlePointerMove = (event: PointerEvent) => {
      const current = dragRef.current;
      if (!current) return;
      const next = calculateEdit(current, event.clientX, event.altKey, event.shiftKey);
      dragRef.current = next;
      setDrag(next);
      setBlockedMessage(next.blockedMessage);
      if (next.blockedMessage) clearPreview(next.originalCue.id);
      else queuePreview(next.originalCue.id, next.words);
    };
    const handlePointerUp = () => {
      const current = dragRef.current;
      if (current?.moved && !current.blockedMessage) {
        const message = onCommit(
          current.originalCue.id,
          current.commitWordId,
          current.edit,
          current.interactionId,
        );
        if (message) setBlockedMessage(message);
      }
      if (current?.moved) suppressClickRef.current = true;
      if (current) clearPreview(current.originalCue.id);
      dragRef.current = null;
      setDrag(null);
    };
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      const current = dragRef.current;
      if (current) clearPreview(current.originalCue.id);
      dragRef.current = null;
      setDrag(null);
      setBlockedMessage(null);
      setAnnouncement("Word timing edit cancelled.");
    };
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp, { once: true });
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [calculateEdit, clearPreview, drag, onCommit, queuePreview]);

  function startDrag(
    word: TimedWord,
    mode: DragMode,
    event: ReactPointerEvent<HTMLElement>,
  ) {
    if (!cue) return;
    event.preventDefault();
    event.stopPropagation();
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      // Synthetic test events have no active browser pointer; real pointers are captured.
    }
    interactionSequenceRef.current += 1;
    const initial: WordDrag = {
      mode,
      wordId: word.id,
      commitWordId: word.id,
      originClientX: event.clientX,
      originalCue: cue,
      edit: { type: "move", deltaMs: 0 },
      words: cue.words,
      blockedMessage: null,
      snappedSource: null,
      snappedTimeMs: null,
      moved: false,
      interactionId: interactionKey(cue.id, word.id, mode, interactionSequenceRef.current),
    };
    dragRef.current = initial;
    setDrag(initial);
    setFocusedWordId(word.id);
    setBlockedMessage(null);
  }

  function applyKeyboardEdit(
    word: TimedWord,
    edit: WordTimingEdit,
    part: string,
  ) {
    if (!cue) return;
    if (!keyboardInteractionRef.current) {
      interactionSequenceRef.current += 1;
      keyboardInteractionRef.current = interactionKey(
        cue.id,
        word.id,
        part,
        interactionSequenceRef.current,
      );
    }
    const plan = planWordEdit(cue, word.id, edit);
    const issue = plan.errors[0];
    if (issue) {
      setBlockedMessage(issue.message);
      setAnnouncement(issue.message);
      return;
    }
    const message = onCommit(cue.id, word.id, edit, keyboardInteractionRef.current);
    if (message) {
      setBlockedMessage(message);
      setAnnouncement(message);
      return;
    }
    const changed = plan.words.find((item) => item.id === word.id) ?? word;
    setBlockedMessage(null);
    setAnnouncement(`${changed.text}: start ${formatWordTime(changed.startMs)}, end ${formatWordTime(changed.endMs)}.`);
  }

  function keyboardStep(event: KeyboardEvent, direction: -1 | 1): number {
    return direction * WORD_STRIP_KEYBOARD_STEP_MS * (event.shiftKey ? 10 : 1);
  }

  if (!cue) {
    return (
      <div className="cd-word-strip" aria-label="Word timing">
        <div className="cd-word-strip-header"><strong title="Approximate word timing" aria-description="Approximate word timing">Word timing</strong>
          <p className="cd-word-strip-empty">Select a caption to edit its word timing.</p>
        </div>
      </div>
    );
  }

  const automatic = !cue.words.some((word) => word.timingSource === "manual");
  const timingDescription = cue.words.some(word => word.timingSource === "approximate") ? "Approximate word timing" : "Stored word timing";

  return (
    <div
      className="cd-word-strip"
      aria-label="Word timing"
      data-timing={automatic ? "automatic" : "manual"}
      data-speech-edges={speechEdgesMs.join(",")}
    >
      <div className="cd-word-strip-header">
        <strong title={timingDescription} aria-description={timingDescription}>Word timing</strong>
        <span>{automatic ? "Automatic" : "Hand-edited"} · {cue.words.length} {cue.words.length === 1 ? "word" : "words"}</span>
        <Button
          size="sm"
          variant="secondary"
          disabled={automatic}
          title={automatic ? "Word timing is already automatic." : undefined}
          onClick={() => onReset(cue.id)}
        >
          Reset word timing
        </Button>
        {onRestoreZoom && <Button ref={restoreZoomButtonRef} size="sm" variant="secondary" onClick={onRestoreZoom}>Back to previous zoom</Button>}
      </div>
      {needsMoreZoom ? (
        <div className="cd-word-strip-zoom">
          <span>Zoom in to edit word timing.</span>
          {onZoomToCaption && <Button ref={zoomButtonRef} size="sm" variant="secondary" onClick={onZoomToCaption}>Zoom to this caption</Button>}
        </div>
      ) : (
        <div className="cd-word-strip-lane" role="group" aria-label={`Words in ${cue.text}`}>
          {ghostLayouts.map((layout) => (
            <span
              key={`ghost-${layout.id}`}
              className="cd-word-chip-ghost"
              aria-hidden="true"
              ref={(element) => {
                element?.style.setProperty("--cd-word-left", `${layout.leftPx}px`);
                element?.style.setProperty("--cd-word-width", `${layout.widthPx}px`);
              }}
            />
          ))}
          {displayedWords.map((word, index) => {
            const layout = layouts[index];
            const previousWord = displayedWords[index - 1];
            const nextWord = displayedWords[index + 1];
            const touchesPrevious = previousWord?.endMs === word.startMs;
            const touchesNext = nextWord?.startMs === word.endMs;
            const isBlocked = Boolean(drag?.wordId === word.id && drag.blockedMessage);
            const label = `${word.text}, start ${formatWordTime(word.startMs)}, end ${formatWordTime(word.endMs)}`;
            return (
              <div
                key={word.id}
                className={`cd-word-chip${focusedWordId === word.id ? " cd-word-chip-selected" : ""}${isBlocked ? " cd-word-chip-blocked" : ""}`}
                data-word-id={word.id}
                data-start-ms={word.startMs}
                data-end-ms={word.endMs}
                ref={(element) => {
                  element?.style.setProperty("--cd-word-left", `${layout.leftPx}px`);
                  element?.style.setProperty("--cd-word-width", `${layout.widthPx}px`);
                }}
              >
                <button
                  type="button"
                  className="cd-word-chip-body"
                  aria-label={label}
                  title={word.text}
                  tabIndex={(focusedWordId ?? cue.words[0]?.id) === word.id ? 0 : -1}
                  onFocus={() => setFocusedWordId(word.id)}
                  onBlur={() => { keyboardInteractionRef.current = null; }}
                  onClick={() => {
                    if (suppressClickRef.current) {
                      suppressClickRef.current = false;
                      return;
                    }
                    setFocusedWordId(word.id);
                    onSeek(word.startMs);
                  }}
                  onPointerDown={(event) => startDrag(word, "move", event)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      onSeek(word.startMs);
                    } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                      event.preventDefault();
                      applyKeyboardEdit(word, {
                        type: "move",
                        deltaMs: keyboardStep(event, event.key === "ArrowLeft" ? -1 : 1),
                      }, "move");
                    }
                  }}
                >
                  <span>{word.text}</span>
                </button>
                <span
                  className="cd-word-handle cd-word-handle-start"
                  role="slider"
                  tabIndex={0}
                  aria-label={`Start boundary for ${word.text}`}
                  aria-valuemin={cue.startMs}
                  aria-valuemax={word.endMs}
                  aria-valuenow={word.startMs}
                  aria-valuetext={formatWordTime(word.startMs)}
                  onFocus={() => setFocusedWordId(word.id)}
                  onBlur={() => { keyboardInteractionRef.current = null; }}
                  onPointerDown={(event) => startDrag(
                    word,
                    touchesPrevious ? "boundary-left" : "resize-start",
                    event,
                  )}
                  onKeyDown={(event) => {
                    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                    event.preventDefault();
                    const timeMs = word.startMs + keyboardStep(
                      event,
                      event.key === "ArrowLeft" ? -1 : 1,
                    );
                    const previous = cue.words[index - 1];
                    applyKeyboardEdit(
                      touchesPrevious && previous ? previous : word,
                      touchesPrevious && previous
                        ? { type: "boundary", timeMs, single: event.shiftKey, side: "next" }
                        : { type: "resize-start", timeMs },
                      "start",
                    );
                  }}
                />
                <span
                  className="cd-word-handle cd-word-handle-end"
                  role="slider"
                  tabIndex={0}
                  aria-label={`End boundary for ${word.text}`}
                  aria-valuemin={word.startMs}
                  aria-valuemax={cue.endMs}
                  aria-valuenow={word.endMs}
                  aria-valuetext={formatWordTime(word.endMs)}
                  onFocus={() => setFocusedWordId(word.id)}
                  onBlur={() => { keyboardInteractionRef.current = null; }}
                  onPointerDown={(event) => startDrag(
                    word,
                    touchesNext ? "boundary-right" : "resize-end",
                    event,
                  )}
                  onKeyDown={(event) => {
                    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                    event.preventDefault();
                    const timeMs = word.endMs + keyboardStep(
                      event,
                      event.key === "ArrowLeft" ? -1 : 1,
                    );
                    applyKeyboardEdit(
                      word,
                      touchesNext
                        ? { type: "boundary", timeMs, single: event.shiftKey, side: "previous" }
                        : { type: "resize-end", timeMs },
                      "end",
                    );
                  }}
                />
              </div>
            );
          })}
          {drag?.snappedSource && (
            <span
              className="cd-word-snap-indicator"
              role="status"
              ref={(element) => element?.style.setProperty(
                "--cd-word-snap-left",
                `${(drag.snappedTimeMs ?? 0) * pixelsPerMs}px`,
              )}
            >
              <span>Snapped to {drag.snappedSource.replace("-", " ")}.</span>
            </span>
          )}
        </div>
      )}
      <div className="cd-word-strip-footer">
        <p className="cd-word-strip-note">
          {timingAdjusted ? `Offset ${wordTiming.offsetMs >= 0 ? "+" : ""}${wordTiming.offsetMs} ms, speed ${wordTiming.speed.toFixed(2)}× is applied after these edits.` : ""}
        </p>
        <p className="cd-word-strip-error" role="status" aria-live="polite">
          {blockedMessage || announcement || zoomNotice}
        </p>
      </div>
    </div>
  );
}
