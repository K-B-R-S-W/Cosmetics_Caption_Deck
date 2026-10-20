"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/Button";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import {
  resolveCaptionStyle,
  type CaptionCommand,
  type CaptionGlobalStyle,
  type ProjectDocument,
} from "@/lib/captions";
import { FONT_INVENTORY } from "@/lib/fonts/fontInventory";
import { paintFrame } from "@/lib/renderer/canvasRenderer";

type Scope = "global" | "selected";
type Section = "styles" | "fonts";

function Preview({ captionStyle }: { captionStyle: CaptionGlobalStyle }) {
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
    paintFrame(context, source, canvas.width, canvas.height, 0, [{
      s: 0,
      e: 1,
      t: "සිංහල Caption Preview",
      style: captionStyle,
    }], captionStyle, source.width, source.height);
  }, [captionStyle]);
  return <canvas ref={canvasRef} width={560} height={180} className="cd-style-preview" aria-label="Caption style preview" />;
}

export function StyleInspector({
  document,
  dispatch,
}: Readonly<{
  document: ProjectDocument;
  dispatch: (command: CaptionCommand) => void;
}>) {
  const [scope, setScope] = useState<Scope>("global");
  const [section, setSection] = useState<Section>("styles");
  const interactionId = useRef<string | undefined>(undefined);
  const selectedCue = document.cues.find((cue) => cue.id === document.selectedCueId);
  const effectiveScope = scope === "selected" && !selectedCue ? "global" : scope;
  const style = useMemo(
    () => selectedCue && effectiveScope === "selected"
      ? resolveCaptionStyle(document, selectedCue)
      : document.globalStyle,
    [document, effectiveScope, selectedCue],
  );

  const setProperty = <K extends keyof CaptionGlobalStyle>(
    property: K,
    value: CaptionGlobalStyle[K],
    interaction?: string,
  ) => {
    dispatch(effectiveScope === "selected" && selectedCue
      ? { type: "setCueStyleProperty", cueId: selectedCue.id, property, value, interactionId: interaction }
      : { type: "setGlobalStyleProperty", property, value, interactionId: interaction });
  };
  const slider = (property: keyof CaptionGlobalStyle, value: number) => {
    setProperty(property, value, interactionId.current);
  };
  const sliderEvents = {
    onPointerDown: () => {
      interactionId.current = `style-${Date.now()}-${Math.random()}`;
    },
    onPointerUp: () => {
      interactionId.current = undefined;
    },
  };

  return (
    <div className="cd-panel-section">
      <SegmentedControl
        options={[{ value: "styles", label: "Styles" }, { value: "fonts", label: "Fonts" }]}
        value={section}
        onChange={setSection}
        name="caption-style-section"
        size="sm"
        ariaLabel="Caption style section"
      />
      <SegmentedControl
        options={[{ value: "global", label: "Global" }, { value: "selected", label: "Selected cue" }]}
        value={effectiveScope}
        onChange={setScope}
        name="caption-style-scope"
        size="sm"
        ariaLabel="Caption style scope"
      />
      {!selectedCue && scope === "selected" && (
        <p className="cd-panel-desc" role="status">Select a caption to edit its override.</p>
      )}
      <Preview captionStyle={style} />

      {section === "fonts" ? (
        <>
          <label className="cd-control-group">
            <span className="cd-control-label">Font family</span>
            <select className="cd-control-select" value={style.fontFamily} onChange={(event) =>
              setProperty("fontFamily", event.target.value as CaptionGlobalStyle["fontFamily"])
            }>
              {FONT_INVENTORY.map((font) => (
                <option key={font.id} value={font.id}>{font.name} · {font.encoding}</option>
              ))}
            </select>
          </label>
          <label className="cd-control-group">
            <span className="cd-control-label">Verified weight</span>
            <select className="cd-control-select" value={style.fontWeight} onChange={(event) =>
              setProperty("fontWeight", Number(event.target.value) as 400 | 700)
            }>
              <option value="400">Regular 400</option>
              <option value="700">Bold 700</option>
            </select>
          </label>
          <label className="cd-checkbox-label">
            <input type="checkbox" checked={false} disabled />
            <span>Italic unavailable in the bundled files</span>
          </label>
          <p className="cd-panel-desc">Bundled Unicode/Latin fonts only. Remote fonts are not supported.</p>
        </>
      ) : (
        <>
          <Range label="Size" value={style.fontSize} min={0.025} max={0.12} step={0.005} onChange={(v) => slider("fontSize", v)} events={sliderEvents} />
          <Range label="Letter spacing" value={style.letterSpacingEm} min={-0.05} max={0.2} step={0.01} onChange={(v) => slider("letterSpacingEm", v)} events={sliderEvents} />
          <Range label="Line height" value={style.lineHeight} min={0.9} max={2} step={0.05} onChange={(v) => slider("lineHeight", v)} events={sliderEvents} />
          <Range label="Maximum line width" value={style.maxLineWidth} min={0.4} max={0.95} step={0.05} onChange={(v) => slider("maxLineWidth", v)} events={sliderEvents} />
          <Select label="Alignment" value={style.alignment} values={["left", "center", "right"]} onChange={(v) => setProperty("alignment", v as CaptionGlobalStyle["alignment"])} />
          <Color label="Fill" value={style.fillColor} onChange={(v) => setProperty("fillColor", v)} />
          <Color label="Outline" value={style.outlineColor} onChange={(v) => setProperty("outlineColor", v)} />
          <Range label="Outline width" value={style.outlineWidthEm} min={0} max={0.3} step={0.01} onChange={(v) => slider("outlineWidthEm", v)} events={sliderEvents} />
          <Color label="Shadow" value={style.shadowColor} onChange={(v) => setProperty("shadowColor", v)} />
          <Range label="Shadow blur" value={style.shadowBlurEm} min={0} max={0.5} step={0.01} onChange={(v) => slider("shadowBlurEm", v)} events={sliderEvents} />
          <Range label="Shadow X offset" value={style.shadowOffsetXEm} min={-0.5} max={0.5} step={0.01} onChange={(v) => slider("shadowOffsetXEm", v)} events={sliderEvents} />
          <Range label="Shadow Y offset" value={style.shadowOffsetYEm} min={-0.5} max={0.5} step={0.01} onChange={(v) => slider("shadowOffsetYEm", v)} events={sliderEvents} />
          <Select label="Background" value={style.background.mode} values={["none", "box", "pill"]} onChange={(mode) => setProperty("background", { ...style.background, mode: mode as "none" | "box" | "pill" })} />
          <Color label="Background color" value={style.background.color} onChange={(color) => setProperty("background", { ...style.background, color })} />
          <Range label="Background opacity" value={style.background.opacity} min={0} max={1} step={0.05} onChange={(opacity) => setProperty("background", { ...style.background, opacity }, interactionId.current)} events={sliderEvents} />
          <Range label="Background padding" value={style.background.paddingEm} min={0} max={1} step={0.05} onChange={(paddingEm) => setProperty("background", { ...style.background, paddingEm }, interactionId.current)} events={sliderEvents} />
          <Range label="Background radius" value={style.background.radiusEm} min={0} max={1} step={0.05} onChange={(radiusEm) => setProperty("background", { ...style.background, radiusEm }, interactionId.current)} events={sliderEvents} />
        </>
      )}
      {effectiveScope === "selected" && selectedCue && (
        <Button size="sm" variant="secondary" onClick={() => dispatch({ type: "resetCueStyle", cueId: selectedCue.id })}>
          Reset selected cue to Global
        </Button>
      )}
    </div>
  );
}

function Range({ label, value, min, max, step, onChange, events }: Readonly<{
  label: string; value: number; min: number; max: number; step: number;
  onChange: (value: number) => void;
  events: { onPointerDown: () => void; onPointerUp: () => void };
}>) {
  return <label className="cd-control-group"><span className="cd-control-label">{label}: {value}</span><input className="cd-panel-range" type="range" value={value} min={min} max={max} step={step} onChange={(event) => onChange(Number(event.target.value))} {...events} /></label>;
}

function Color({ label, value, onChange }: Readonly<{ label: string; value: string; onChange: (value: string) => void }>) {
  const safeValue = /^#[0-9a-f]{6}$/iu.test(value) ? value : ["#", "000000"].join("");
  return <label className="cd-control-group"><span className="cd-control-label">{label}</span><input className="cd-style-color" type="color" value={safeValue} onChange={(event) => onChange(event.target.value)} /></label>;
}

function Select({ label, value, values, onChange }: Readonly<{ label: string; value: string; values: readonly string[]; onChange: (value: string) => void }>) {
  return <label className="cd-control-group"><span className="cd-control-label">{label}</span><select className="cd-control-select" value={value} onChange={(event) => onChange(event.target.value)}>{values.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>;
}
