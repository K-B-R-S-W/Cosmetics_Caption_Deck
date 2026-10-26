"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/Button";
import {
  formatCaptionTime,
  parseCaptionTime,
  planShift,
  planStretch,
  type CaptionCommand,
  type CaptionCue,
  type RangeTimingPlan,
} from "@/lib/captions";

type PreviewPayload = Readonly<{
  plan: RangeTimingPlan;
  command: Extract<CaptionCommand, { type: "shiftCues" | "stretchCues" }>;
}>;

type RangeTimingPanelProps = Readonly<{
  cues: readonly CaptionCue[];
  rangeIds: readonly string[];
  videoDurationMs: number;
  onPreview: (preview: PreviewPayload | null) => void;
  onApply: (command: CaptionCommand) => void;
  onCancel: () => void;
  onReset: () => void;
  notice?: string | null;
}>;

export function RangeTimingPanel({
  cues,
  rangeIds,
  videoDurationMs,
  onPreview,
  onApply,
  onCancel,
  onReset,
  notice = null,
}: RangeTimingPanelProps) {
  const range = useMemo(
    () => cues.filter((cue) => rangeIds.includes(cue.id)),
    [cues, rangeIds],
  );
  const first = range[0];
  const last = range.at(-1);
  const [mode, setMode] = useState<"shift" | "stretch">("shift");
  const [shiftValue, setShiftValue] = useState("0.030");
  const [shiftDirection, setShiftDirection] = useState<1 | -1>(1);
  const [startValue, setStartValue] = useState(() => formatCaptionTime(first?.startMs ?? 0));
  const [endValue, setEndValue] = useState(() => formatCaptionTime(last?.endMs ?? 0));
  const [preview, setPreview] = useState<PreviewPayload | null>(null);
  const [inputMessage, setInputMessage] = useState<string | null>(null);

  const previewShift = useCallback((value: string, direction: 1 | -1) => {
    const parsed = parseCaptionTime(value);
    if (!parsed.ok) {
      setInputMessage(parsed.message);
      setPreview(null);
      onPreview(null);
      return;
    }
    const command = {
      type: "shiftCues" as const,
      cueIds: rangeIds,
      deltaMs: parsed.milliseconds * direction,
    };
    const next = { plan: planShift(cues, rangeIds, command.deltaMs, videoDurationMs), command };
    setInputMessage(null);
    setPreview(next);
    onPreview(next);
  }, [cues, onPreview, rangeIds, videoDurationMs]);

  const previewStretch = useCallback((start: string, end: string) => {
    const parsedStart = parseCaptionTime(start);
    const parsedEnd = parseCaptionTime(end);
    if (!parsedStart.ok || !parsedEnd.ok || !first || !last) {
      setInputMessage(!parsedStart.ok ? parsedStart.message : !parsedEnd.ok ? parsedEnd.message : "Select a caption range.");
      setPreview(null);
      onPreview(null);
      return;
    }
    const command = {
      type: "stretchCues" as const,
      firstCueId: first.id,
      lastCueId: last.id,
      newStartMs: parsedStart.milliseconds,
      newEndMs: parsedEnd.milliseconds,
    };
    const next = {
      plan: planStretch(cues, first.id, last.id, command.newStartMs, command.newEndMs, videoDurationMs),
      command,
    };
    setInputMessage(null);
    setPreview(next);
    onPreview(next);
  }, [cues, first, last, onPreview, videoDurationMs]);

  useEffect(() => {
    return () => onPreview(null);
  }, [onPreview]);

  if (!first || !last) return null;
  const oldSpan = last.endMs - first.startMs;
  const proposedSpan = preview
    ? preview.plan.summary.newEndMs - preview.plan.summary.newStartMs
    : Number.NaN;
  const percent = oldSpan > 0 && Number.isFinite(proposedSpan)
    ? Math.round((proposedSpan / oldSpan - 1) * 100)
    : 0;
  const ratioText = percent === 0
    ? "Caption timing speed is unchanged."
    : `Captions will play ${Math.abs(percent)} percent ${percent > 0 ? "slower" : "faster"}.`;
  const spanMs = last.endMs - first.startMs;

  return (
    <section className="cd-range-timing-panel" aria-labelledby="range-timing-heading">
      <header>
        <div>
          <h3 id="range-timing-heading">Range timing</h3>
          <p aria-live="polite">{range.length} captions selected · {(spanMs / 1_000).toFixed(3)} seconds total span</p>
        </div>
        <Button size="sm" variant="ghost" onClick={onCancel}>Clear range</Button>
      </header>
      <div className="cd-range-mode" role="group" aria-label="Range timing operation">
        <button type="button" aria-pressed={mode === "shift"} onClick={() => {
          setMode("shift");
          previewShift(shiftValue, shiftDirection);
        }}>Shift</button>
        <button type="button" aria-pressed={mode === "stretch"} onClick={() => {
          setMode("stretch");
          previewStretch(startValue, endValue);
        }}>Stretch / compress</button>
      </div>
      {mode === "shift" ? (
        <div className="cd-range-controls">
          <label>
            <span>Shift amount</span>
            <input
              aria-label="Range shift amount"
              inputMode="decimal"
              value={shiftValue}
              onChange={(event) => {
                setShiftValue(event.target.value);
                previewShift(event.target.value, shiftDirection);
              }}
            />
          </label>
          <div className="cd-range-quick-values" aria-label="Quick shift amounts">
            {[30, 100, 1_000].map((amount) => (
              <Button key={amount} size="sm" variant="secondary" onClick={() => {
                const value = formatCaptionTime(amount);
                setShiftValue(value);
                previewShift(value, shiftDirection);
              }}>{amount === 1_000 ? "1 s" : `${amount} ms`}</Button>
            ))}
          </div>
          <Button size="sm" variant="secondary" aria-pressed={shiftDirection === -1} onClick={() => {
            setShiftDirection(-1);
            previewShift(shiftValue, -1);
          }}>Shift earlier</Button>
          <Button size="sm" variant="secondary" aria-pressed={shiftDirection === 1} onClick={() => {
            setShiftDirection(1);
            previewShift(shiftValue, 1);
          }}>Shift later</Button>
        </div>
      ) : (
        <div className="cd-range-controls">
          <label>
            <span>First caption new start</span>
            <input aria-label="Range new start" inputMode="decimal" value={startValue} onChange={(event) => {
              setStartValue(event.target.value);
              previewStretch(event.target.value, endValue);
            }} />
          </label>
          <label>
            <span>Last caption new end</span>
            <input aria-label="Range new end" inputMode="decimal" value={endValue} onChange={(event) => {
              setEndValue(event.target.value);
              previewStretch(startValue, event.target.value);
            }} />
          </label>
          <p className="cd-range-ratio">{ratioText}</p>
        </div>
      )}
      {inputMessage && <p className="cd-range-error" role="alert">{inputMessage}</p>}
      {preview?.plan.errors.map((error) => (
        <p key={`${error.code}-${error.cueId ?? "range"}`} className="cd-range-error" role="alert">{error.message}</p>
      ))}
      {preview?.plan.warnings.map((warning) => (
        <p key={`${warning.code}-${warning.cueId}`} className="cd-range-warning">{warning.message}</p>
      ))}
      {notice && <p className="cd-panel-desc" role="status">{notice}</p>}
      <div className="cd-range-actions">
        <Button size="sm" variant="secondary" onClick={onReset}>Reset range timing</Button>
        <Button size="sm" variant="secondary" onClick={() => {
          setPreview(null);
          onPreview(null);
        }}>Cancel preview</Button>
        <Button
          size="sm"
          variant="primary"
          disabled={!preview || preview.plan.errors.length > 0}
          onClick={() => preview && onApply(preview.command)}
        >Apply</Button>
      </div>
    </section>
  );
}

export type { PreviewPayload as RangeTimingPreview };
