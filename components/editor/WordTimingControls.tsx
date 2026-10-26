"use client";

import { useRef } from "react";

import { Button } from "@/components/ui/Button";
import {
  DEFAULT_WORD_TIMING,
  WORD_TIMING_LIMITS,
  mapWordTimes,
  normalizeWordTiming,
  resolveWordTiming,
  type CaptionCommand,
  type CaptionCue,
  type ProjectDocument,
} from "@/lib/captions";

type WordTimingScope = "global" | "selected";

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

export function describeWordTiming(offsetMs: number, speed: number): string {
  const offset = offsetMs === 0
    ? "Highlight starts with the voice"
    : `Highlight starts ${Math.abs(offsetMs)} ms ${offsetMs > 0 ? "later" : "earlier"}`;
  if (speed === 1) return `${offset}, at the recorded word speed.`;
  const percent = Math.round(Math.abs(1 / speed - 1) * 100);
  return `${offset}, and runs ${percent} percent ${speed < 1 ? "slower" : "faster"}.`;
}

export function WordTimingControls({
  document,
  selectedCue,
  scope,
  highlightMode,
  dispatch,
}: Readonly<{
  document: ProjectDocument;
  selectedCue: CaptionCue | undefined;
  scope: WordTimingScope;
  highlightMode: ProjectDocument["highlight"]["mode"];
  dispatch: (command: CaptionCommand) => void;
}>) {
  const interactionId = useRef<string | undefined>(undefined);
  const cue = scope === "selected" ? selectedCue : undefined;
  const timing = resolveWordTiming(document, cue);
  const overrideCount = document.cues.filter((item) => item.wordTimingOverride).length;
  const mapped = cue
    ? mapWordTimes(cue.words, cue.startMs, cue.endMs, timing)
    : null;
  const update = (changes: Partial<typeof timing>, interaction = interactionId.current) => {
    const next = normalizeWordTiming({ ...timing, ...changes });
    dispatch(scope === "selected" && cue
      ? { type: "setCueWordTiming", cueId: cue.id, wordTiming: next, interactionId: interaction }
      : { type: "setGlobalWordTiming", wordTiming: next, interactionId: interaction });
  };
  const sliderEvents = {
    onPointerDown: () => {
      interactionId.current = `word-timing-${Date.now()}-${Math.random()}`;
    },
    onPointerUp: () => {
      interactionId.current = undefined;
    },
  };
  const setOffset = (value: number) => update({
    offsetMs: clamp(Math.round(value), WORD_TIMING_LIMITS.minimumOffsetMs,
      WORD_TIMING_LIMITS.maximumOffsetMs),
  });
  const setSpeed = (value: number) => update({
    speed: clamp(value, WORD_TIMING_LIMITS.minimumSpeed, WORD_TIMING_LIMITS.maximumSpeed),
  });

  return (
    <section className="cd-word-timing" aria-labelledby="cd-word-timing-heading">
      <h3 id="cd-word-timing-heading" className="cd-word-timing-heading">Word timing</h3>
      {cue?.words.some((word) => word.timingSource === "approximate") && (
        <p className="cd-helper-text">Word timing is estimated for this cue.</p>
      )}
      {scope === "global" ? (
        <p className="cd-helper-text">Applies to captions without a word-timing override. {overrideCount} cue{overrideCount === 1 ? "" : "s"} overridden.</p>
      ) : cue?.wordTimingOverride ? (
        <p className="cd-helper-text" role="status">This cue uses a word-timing override.</p>
      ) : (
        <p className="cd-helper-text">This cue currently uses the Global word timing.</p>
      )}
      <div className="cd-word-timing-control">
        <label className="cd-control-group">
          <span className="cd-control-label">Offset</span>
          <input aria-label="Word timing offset" className="cd-panel-range" type="range" min={WORD_TIMING_LIMITS.minimumOffsetMs}
            max={WORD_TIMING_LIMITS.maximumOffsetMs} step={WORD_TIMING_LIMITS.offsetStepMs}
            value={timing.offsetMs} onChange={(event) => setOffset(Number(event.target.value))}
            {...sliderEvents} />
        </label>
        <label className="cd-control-group">
          <span className="cd-control-label">ms</span>
          <span className="cd-signed-offset">
          {timing.offsetMs >= 0 && <span aria-hidden="true">+</span>}
          <input aria-label="Offset (ms)" className="cd-input" type="number" min={WORD_TIMING_LIMITS.minimumOffsetMs}
            max={WORD_TIMING_LIMITS.maximumOffsetMs} step={WORD_TIMING_LIMITS.offsetStepMs}
            value={timing.offsetMs} onChange={(event) => setOffset(Number(event.target.value))} />
          </span>
        </label>
        <Button size="sm" variant="secondary" disabled={timing.offsetMs === 0}
          onClick={() => update({ offsetMs: 0 }, undefined)}>Reset offset</Button>
      </div>
      <p className="cd-helper-text">{timing.offsetMs === 0 ? "Starts with the voice." : `Starts ${Math.abs(timing.offsetMs)} ms ${timing.offsetMs > 0 ? "later" : "earlier"}.`} Use negative values for earlier highlighting.</p>
      <div className="cd-word-timing-control">
        <label className="cd-control-group">
          <span className="cd-control-label">Speed</span>
          <input aria-label="Word speed" className="cd-panel-range" type="range" min={WORD_TIMING_LIMITS.minimumSpeed}
            max={WORD_TIMING_LIMITS.maximumSpeed} step={WORD_TIMING_LIMITS.speedStep}
            value={timing.speed} onChange={(event) => setSpeed(Number(event.target.value))}
            {...sliderEvents} />
        </label>
        <label className="cd-control-group">
          <span className="cd-control-label">×</span>
          <input aria-label="Speed multiplier" className="cd-input" type="number" min={WORD_TIMING_LIMITS.minimumSpeed}
            max={WORD_TIMING_LIMITS.maximumSpeed} step={WORD_TIMING_LIMITS.speedStep}
            value={timing.speed.toFixed(2)} onChange={(event) => setSpeed(Number(event.target.value))} />
        </label>
        <Button size="sm" variant="secondary" disabled={timing.speed === 1}
          onClick={() => update({ speed: 1 }, undefined)}>Reset speed</Button>
      </div>
      <p className="cd-helper-text">{timing.speed.toFixed(2)}× recorded speed. Lower values make highlighting take longer.</p>
      {mapped && mapped.collapsedAtEnd > 0 ? (
        <p className="cd-warning-text" role="status">The last {mapped.collapsedAtEnd} word{mapped.collapsedAtEnd === 1 ? "" : "s"} will not be highlighted before the caption ends.</p>
      ) : null}
      {highlightMode === "off" ? (
        <p className="cd-helper-text">Word timing only affects Active word and Sweep modes.</p>
      ) : null}
      <Button size="sm" variant="secondary"
        disabled={scope === "selected" ? !cue?.wordTimingOverride : timing.offsetMs === DEFAULT_WORD_TIMING.offsetMs && timing.speed === DEFAULT_WORD_TIMING.speed}
        onClick={() => dispatch(scope === "selected" && cue
          ? { type: "resetCueWordTiming", cueId: cue.id }
          : { type: "resetGlobalWordTiming" })}>
        Reset {scope === "selected" ? "selected cue timing" : "word timing"}
      </Button>
    </section>
  );
}
