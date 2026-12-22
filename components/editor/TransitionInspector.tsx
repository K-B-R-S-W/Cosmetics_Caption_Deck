"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/Button";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import {
  TRANSITION_CONSTANTS,
  getEffectiveTransitionDurationMs,
  resolveCaptionStyle,
  resolveCaptionTransition,
  type CaptionCommand,
  type CaptionTransition,
  type CaptionTransitionEffect,
  type ProjectDocument,
} from "@/lib/captions";
import { isCanvasFilterSupported, paintFrame } from "@/lib/renderer/canvasRenderer";

type TransitionScope = "global" | "selected";

const EFFECT_LABELS: Record<CaptionTransitionEffect, string> = {
  none: "None",
  "soft-rise": "Soft rise",
  fade: "Fade",
  pop: "Pop / scale",
  "slide-up": "Slide up",
  "slide-down": "Slide down",
  "glide-left": "Glide left",
  "glide-right": "Glide right",
  "soft-zoom": "Soft zoom",
  "zoom-in": "Zoom in",
  "zoom-out": "Zoom out",
  "spring-pop": "Spring pop",
  "float-in": "Float in",
  bounce: "Bounce",
  "drop-and-settle": "Drop and settle",
  flash: "Flash",
  swing: "Swing",
  "blur-in": "Blur in",
  glitch: "Glitch",
  typewriter: "Typewriter",
  "word-by-word": "Word by word",
  "compact-emphasis": "Compact emphasis",
};

const EFFECT_GROUPS: ReadonlyArray<Readonly<{
  label: string;
  effects: readonly CaptionTransitionEffect[];
}>> = [
  { label: "Fades", effects: ["none", "fade", "flash", "blur-in"] },
  { label: "Slides", effects: ["soft-rise", "slide-up", "slide-down", "glide-left", "glide-right", "float-in", "drop-and-settle"] },
  { label: "Zooms", effects: ["pop", "soft-zoom", "zoom-in", "zoom-out", "spring-pop"] },
  { label: "Text reveal", effects: ["typewriter", "word-by-word"] },
  { label: "Playful", effects: ["bounce", "swing", "glitch", "compact-emphasis"] },
];

function subscribeCanvasFilterSupport(): () => void {
  return () => undefined;
}

function getCanvasFilterSupport(): boolean | null {
  const probe = globalThis.document?.createElement("canvas").getContext("2d");
  return probe ? isCanvasFilterSupported(probe) : false;
}

export function TransitionInspector({
  document,
  dispatch,
  reducedMotionPreview,
  onReducedMotionPreviewChange,
  scope: controlledScope,
}: Readonly<{
  /** Set by the new editor, which owns one "Apply to" control for every panel. */
  scope?: TransitionScope;
  document: ProjectDocument;
  dispatch: (command: CaptionCommand) => void;
  reducedMotionPreview: boolean;
  onReducedMotionPreviewChange: (value: boolean) => void;
}>) {
  const [ownScope, setScope] = useState<TransitionScope>("global");
  const scope = controlledScope ?? ownScope;
  const canvasFilterSupported = useSyncExternalStore(
    subscribeCanvasFilterSupport,
    getCanvasFilterSupport,
    () => null,
  );
  const selectedCue = document.cues.find((cue) => cue.id === document.selectedCueId);
  const effectiveScope = scope === "selected" && !selectedCue ? "global" : scope;
  const transition = resolveCaptionTransition(
    document,
    effectiveScope === "selected" ? selectedCue : undefined,
  );
  const interactionId = useRef<string | undefined>(undefined);
  const cueDurationMs = selectedCue ? selectedCue.endMs - selectedCue.startMs : null;
  const requestedDurationMs = transition.effect === "none"
    ? 0
    : transition.entranceDurationMs / transition.speed;
  const effectiveDurationMs = cueDurationMs === null
    ? requestedDurationMs
    : getEffectiveTransitionDurationMs(cueDurationMs, transition);

  const update = (
    next: CaptionTransition,
    interaction = interactionId.current,
  ) => {
    dispatch(effectiveScope === "selected" && selectedCue
      ? {
        type: "setCueTransition",
        cueId: selectedCue.id,
        transition: next,
        interactionId: interaction,
      }
      : { type: "setGlobalTransition", transition: next, interactionId: interaction });
  };
  const sliderEvents = {
    onPointerDown: () => {
      interactionId.current = `transition-${Date.now()}-${Math.random()}`;
    },
    onPointerUp: () => {
      interactionId.current = undefined;
    },
  };

  const settings = (
    <>
      <RangeControl
        label="Entrance duration"
        output={`${transition.entranceDurationMs} ms`}
        value={transition.entranceDurationMs}
        min={TRANSITION_CONSTANTS.minimumEntranceDurationMs}
        max={TRANSITION_CONSTANTS.maximumEntranceDurationMs}
        step={50}
        events={sliderEvents}
        onChange={(entranceDurationMs) => update({ ...transition, entranceDurationMs })}
      />
      {effectiveDurationMs < requestedDurationMs && (
        <p className="cd-panel-desc" role="status">
          Effective entrance: {Math.round(effectiveDurationMs)} ms for the selected cue (capped at 50% of cue duration).
        </p>
      )}
      <RangeControl
        label="Animation speed"
        output={`${formatSpeed(transition.speed)}x`}
        value={transition.speed}
        min={TRANSITION_CONSTANTS.minimumSpeed}
        max={TRANSITION_CONSTANTS.maximumSpeed}
        step={0.1}
        events={sliderEvents}
        tick={{ value: 1, label: "1x" }}
        onChange={(speed) => update({ ...transition, speed })}
      />

      <label className="cd-checkbox-label">
        <input
          type="checkbox"
          checked={reducedMotionPreview}
          onChange={(event) => onReducedMotionPreviewChange(event.target.checked)}
        />
        <span>Reduced-motion preview</span>
      </label>
      <p className="cd-panel-desc">
        Preview only. Exported MP4 files always use the selected entrance.
      </p>

      <Button
        size="sm"
        variant="secondary"
        onClick={() => dispatch(effectiveScope === "selected" && selectedCue
          ? { type: "resetCueTransition", cueId: selectedCue.id }
          : { type: "resetGlobalTransition" })}
      >
        {controlledScope ? "Reset entrance" : `Reset ${effectiveScope === "selected" ? "selected cue" : "Global"}`}
      </Button>
    </>
  );
  return (
    <div className="cd-panel-section cd-transition-inspector">
      {!controlledScope && <SegmentedControl
        options={[
          { value: "global", label: "Global" },
          { value: "selected", label: "Selected cue" },
        ]}
        value={effectiveScope}
        onChange={setScope}
        name="caption-transition-scope"
        size="sm"
        ariaLabel="Caption transition scope"
      />}
      {!selectedCue && scope === "selected" && (
        <p className="cd-panel-desc" role="status">
          Select a caption to edit its transition override.
        </p>
      )}

      {/* The new editor puts timing first, so it is not buried under the cards. */}
      {controlledScope && <section className="cd-block"><h3 className="cd-block-title">Timing</h3>{settings}</section>}
      <fieldset className="cd-transition-effects">
        <legend className={controlledScope ? "cd-visually-hidden" : undefined}>Caption entrances</legend>
        {EFFECT_GROUPS.map((group) => (
          <section className="cd-transition-effect-group" aria-labelledby={`transition-group-${group.label.toLowerCase()}`} key={group.label}>
            <h3 id={`transition-group-${group.label.toLowerCase()}`}>{group.label}</h3>
            <div className="cd-transition-card-grid">
              {group.effects.map((effect) => (
                <TransitionCard
                  key={effect}
                  effect={effect}
                  label={EFFECT_LABELS[effect]}
                  selected={transition.effect === effect}
                  captionStyle={selectedCue
                    ? resolveCaptionStyle(document, selectedCue)
                    : document.globalStyle}
                  transition={transition}
                  reducedMotion={reducedMotionPreview}
                  filterSupported={canvasFilterSupported}
                  onSelect={() => update({ ...transition, effect }, undefined)}
                />
              ))}
            </div>
          </section>
        ))}
      </fieldset>

      {!controlledScope && settings}
    </div>
  );
}

function TransitionCard({
  effect,
  label,
  selected,
  captionStyle,
  transition,
  reducedMotion,
  filterSupported,
  onSelect,
}: Readonly<{
  effect: CaptionTransitionEffect;
  label: string;
  selected: boolean;
  captionStyle: ProjectDocument["globalStyle"];
  transition: CaptionTransition;
  reducedMotion: boolean;
  filterSupported: boolean | null;
  onSelect: () => void;
}>) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const source = document.createElement("canvas");
    source.width = canvas.width;
    source.height = canvas.height;
    const sourceContext = source.getContext("2d");
    if (!sourceContext) return;
    sourceContext.fillStyle = getComputedStyle(document.documentElement)
      .getPropertyValue("--surface-2").trim() || "black";
    sourceContext.fillRect(0, 0, source.width, source.height);
    let animationFrame = 0;
    const startedAt = performance.now();
    const draw = (now: number) => {
      const cycleElapsedMs = (now - startedAt) % 6_000;
      const previewTime = reducedMotion
        ? 0.8
        : Math.min(cycleElapsedMs, 4_800) * 0.00025;
      paintFrame(context, source, canvas.width, canvas.height, previewTime, [{
        s: 0,
        e: 1.2,
        t: "Hello ආයුබෝවන්",
        style: captionStyle,
        transition: { ...transition, effect },
      }], captionStyle, source.width, source.height, { reducedMotion });
      animationFrame = requestAnimationFrame(draw);
    };
    animationFrame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(animationFrame);
  }, [captionStyle, effect, reducedMotion, transition]);

  return (
    <button
      type="button"
      className="cd-transition-card"
      aria-label={`${label} caption entrance${selected ? ", selected" : ""}`}
      aria-pressed={selected}
      onClick={onSelect}
    >
      <canvas ref={canvasRef} width={220} height={100} aria-hidden="true" />
      <span>{label}</span>
      <span className="cd-transition-card-note" role="status">
        {effect === "blur-in" && filterSupported === false
          ? "Fade fallback"
          : effect === "typewriter" && captionStyle.sinhalaRendering === "fm-abhaya"
            ? "Legacy words reveal whole"
            : effect === "compact-emphasis"
              ? "CaptionDeck definition"
              : ""}
      </span>
      <span className="cd-transition-card-state" aria-hidden="true">
        {selected ? "✓" : ""}
      </span>
    </button>
  );
}

function RangeControl({
  label,
  output,
  value,
  min,
  max,
  step,
  events,
  tick,
  onChange,
}: Readonly<{
  label: string;
  output: string;
  value: number;
  min: number;
  max: number;
  step: number;
  events: { onPointerDown: () => void; onPointerUp: () => void };
  tick?: Readonly<{ value: number; label: string }>;
  onChange: (value: number) => void;
}>) {
  const id = `transition-${label.toLowerCase().replaceAll(" ", "-")}`;
  const listId = tick ? `${id}-ticks` : undefined;
  return (
    <div className="cd-control-group">
      <label className="cd-control-label" htmlFor={id}>
        {label}<span className="cd-range-colon">: </span><output className="cd-range-value" htmlFor={id}>{output}</output>
      </label>
      <input
        id={id}
        className="cd-panel-range"
        type="range"
        value={value}
        min={min}
        max={max}
        step={step}
        list={listId}
        onChange={(event) => onChange(Number(event.target.value))}
        {...events}
      />
      {tick && (
        <datalist id={listId}>
          <option value={tick.value} label={tick.label} />
        </datalist>
      )}
    </div>
  );
}

function formatSpeed(speed: number): string {
  return Number.isInteger(speed) ? speed.toFixed(0) : speed.toFixed(1);
}
