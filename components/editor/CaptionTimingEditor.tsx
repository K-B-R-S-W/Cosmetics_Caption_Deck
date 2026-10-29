"use client";

import { useRef, useState, type KeyboardEvent } from "react";

import { Button } from "@/components/ui/Button";
import type { CaptionCue } from "@/lib/captions";
import { formatCaptionTime, parseCaptionTime } from "@/lib/captions/textLimits";

export const CAPTION_TIMING_STEP_MS = 30;

type CaptionTimingEditorProps = Readonly<{
  cue: CaptionCue;
  onCommit: (startMs: number, endMs: number) => string | null;
  onReset: () => string | null;
}>;

export function CaptionTimingEditor({ cue, onCommit, onReset }: CaptionTimingEditorProps) {
  const [startValue, setStartValue] = useState(() => formatCaptionTime(cue.startMs));
  const [endValue, setEndValue] = useState(() => formatCaptionTime(cue.endMs));
  const [message, setMessage] = useState<string | null>(null);
  const cancelBlurRef = useRef(false);

  const restoreDraft = () => {
    setStartValue(formatCaptionTime(cue.startMs));
    setEndValue(formatCaptionTime(cue.endMs));
    setMessage(null);
  };

  const commit = () => {
    const start = parseCaptionTime(startValue);
    const end = parseCaptionTime(endValue);
    if (!start.ok || !end.ok) {
      setMessage(!start.ok ? start.message : !end.ok ? end.message : null);
      return;
    }
    const rejection = onCommit(start.milliseconds, end.milliseconds);
    setMessage(rejection);
    if (rejection) return;
    setStartValue(formatCaptionTime(start.milliseconds));
    setEndValue(formatCaptionTime(end.milliseconds));
  };

  const handleKeyDown = (
    event: KeyboardEvent<HTMLInputElement>,
    field: "start" | "end",
  ) => {
    if (event.key === "Escape") {
      event.preventDefault();
      cancelBlurRef.current = true;
      restoreDraft();
      event.currentTarget.blur();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      commit();
      return;
    }
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const parsed = parseCaptionTime(field === "start" ? startValue : endValue);
    const fallback = field === "start" ? cue.startMs : cue.endMs;
    const next = Math.max(
      0,
      (parsed.ok ? parsed.milliseconds : fallback) +
        (event.key === "ArrowUp" ? CAPTION_TIMING_STEP_MS : -CAPTION_TIMING_STEP_MS),
    );
    (field === "start" ? setStartValue : setEndValue)(formatCaptionTime(next));
    setMessage(null);
  };

  const resetAvailable = Boolean(cue.originalTiming) && (
    cue.startMs !== cue.originalTiming?.startMs || cue.endMs !== cue.originalTiming?.endMs
  );
  const resetReason = resetAvailable && cue.originalTiming
    ? `Restores ${formatCaptionTime(cue.originalTiming.startMs)}s–${formatCaptionTime(cue.originalTiming.endMs)}s.`
    : cue.originalTiming
      ? "This caption already uses its original timing."
      : "Original timing is recorded after the first manual timing edit.";

  return (
    <div className="cd-caption-timing-editor" aria-label="Selected caption timing">
      <label>
        <span>Start</span>
        <input
          aria-label="Caption start time"
          inputMode="decimal"
          value={startValue}
          onChange={(event) => setStartValue(event.target.value)}
          onKeyDown={(event) => handleKeyDown(event, "start")}
          onBlur={() => {
            if (cancelBlurRef.current) {
              cancelBlurRef.current = false;
              return;
            }
            commit();
          }}
        />
      </label>
      <label>
        <span>End</span>
        <input
          aria-label="Caption end time"
          inputMode="decimal"
          value={endValue}
          onChange={(event) => setEndValue(event.target.value)}
          onKeyDown={(event) => handleKeyDown(event, "end")}
          onBlur={() => {
            if (cancelBlurRef.current) {
              cancelBlurRef.current = false;
              return;
            }
            commit();
          }}
        />
      </label>
      <Button
        size="sm"
        variant="secondary"
        disabled={!resetAvailable}
        title={resetReason}
        aria-describedby={`timing-reset-${cue.id}`}
        onClick={() => setMessage(onReset())}
      >
        Reset timing
      </Button>
      <span id={`timing-reset-${cue.id}`} className="cd-timing-reset-reason cd-sr-only">
        {resetReason}
      </span>
      <span className="cd-timing-inline-error" role="alert" aria-live="polite">
        {message ?? ""}
      </span>
    </div>
  );
}
