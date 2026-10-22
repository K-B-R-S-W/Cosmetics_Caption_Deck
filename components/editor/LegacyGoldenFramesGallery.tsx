"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { DEFAULT_GLOBAL_STYLE } from "@/lib/captions/document";
import { ensureRenderingFontsLoaded } from "@/lib/fonts/fontLoader";
import { LEGACY_GOLDEN_SENTENCES } from "@/lib/legacyFonts/goldenSentences";
import { paintFrame, type RenderStyle } from "@/lib/renderer/canvasRenderer";

const CANVAS_WIDTH = 720;
const CANVAS_HEIGHT = 220;

const PREJOINED_CANDIDATES = [
  { key: "ï", unicode: "ම්" },
  { key: "õ", unicode: "ව්" },
  { key: "ú", unicode: "වි" },
  { key: "ñ", unicode: "මි" },
  { key: "Í", unicode: "රී" },
  { key: "Ó", unicode: "ථි" },
  { key: "Ü", unicode: "ට්" },
] as const;

function token(canvas: HTMLCanvasElement, name: string): string {
  return getComputedStyle(canvas).getPropertyValue(name).trim();
}

function reviewStyle(
  canvas: HTMLCanvasElement,
  sinhalaRendering: "unicode" | "fm-abhaya",
): RenderStyle {
  const fill = token(canvas, "--cap-white");
  const outline = token(canvas, "--stage-black");
  return {
    ...DEFAULT_GLOBAL_STYLE,
    fc: fill,
    sc: outline,
    sw: 0,
    bold: false,
    fontFamily: "inter",
    sinhalaRendering,
    fontSize: 0.072,
    fontWeight: 400,
    fillColor: fill,
    outlineColor: outline,
    outlineWidthEm: 0,
    shadowColor: outline,
    shadowBlurEm: 0,
    shadowOffsetXEm: 0,
    shadowOffsetYEm: 0,
    maxLineWidth: 0.92,
    placement: {
      x: 0.5,
      y: 0.5,
      clampToFrame: true,
      snapToSafeZone: false,
    },
  };
}

function paintDarkSource(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const source = document.createElement("canvas");
  source.width = canvas.width;
  source.height = canvas.height;
  const context = source.getContext("2d");
  if (!context) return source;
  context.fillStyle = token(canvas, "--stage-black");
  context.fillRect(0, 0, source.width, source.height);
  return source;
}

function SharedRendererCanvas({
  id,
  text,
  mode,
  ready,
  onRendered,
}: Readonly<{
  id: string;
  text: string;
  mode: "unicode" | "fm-abhaya";
  ready: boolean;
  onRendered: (id: string) => void;
}>) {
  const paint = useCallback((canvas: HTMLCanvasElement | null) => {
    if (!canvas || !ready) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    const source = paintDarkSource(canvas);
    const style = reviewStyle(canvas, mode);
    paintFrame(context, source, canvas.width, canvas.height, 1, [{
      s: 0,
      e: 2,
      t: text,
      style,
    }], style, source.width, source.height);
    onRendered(id);
  }, [id, mode, onRendered, ready, text]);

  return (
    <canvas
      ref={paint}
      width={CANVAS_WIDTH}
      height={CANVAS_HEIGHT}
      aria-label={`${mode === "unicode" ? "Unicode" : "FM Abhaya"} rendering of ${text}`}
    />
  );
}

function CandidateGlyphCanvas({
  id,
  candidate,
  ready,
  onRendered,
}: Readonly<{
  id: string;
  candidate: string;
  ready: boolean;
  onRendered: (id: string) => void;
}>) {
  const paint = useCallback((canvas: HTMLCanvasElement | null) => {
    if (!canvas || !ready) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.fillStyle = token(canvas, "--stage-black");
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = token(canvas, "--cap-white");
    context.font = '400 104px "FMAbhaya"';
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(candidate, canvas.width / 2, canvas.height / 2);
    onRendered(id);
  }, [candidate, id, onRendered, ready]);

  return (
    <canvas
      ref={paint}
      width={CANVAS_WIDTH}
      height={CANVAS_HEIGHT}
      aria-label={`Unapproved FM Abhaya pre-joined candidate key ${candidate}`}
    />
  );
}

export function LegacyGoldenFramesGallery() {
  const [fontStatus, setFontStatus] = useState<"loading" | "loaded" | "error">("loading");
  const [rendered, setRendered] = useState<ReadonlySet<string>>(() => new Set());
  const expectedCanvasCount = LEGACY_GOLDEN_SENTENCES.length * 2 + PREJOINED_CANDIDATES.length * 2;

  useEffect(() => {
    let active = true;
    void ensureRenderingFontsLoaded("fm-abhaya")
      .then(() => { if (active) setFontStatus("loaded"); })
      .catch(() => { if (active) setFontStatus("error"); });
    return () => { active = false; };
  }, []);

  const onRendered = useCallback((id: string) => {
    setRendered((current) => {
      if (current.has(id)) return current;
      const next = new Set(current);
      next.add(id);
      return next;
    });
  }, []);

  const renderStatus = useMemo(() => {
    if (fontStatus === "error") return "error";
    return fontStatus === "loaded" && rendered.size === expectedCanvasCount
      ? "ready"
      : "loading";
  }, [expectedCanvasCount, fontStatus, rendered.size]);

  return (
    <main
      className="cd-legacy-golden-review"
      data-font-status={fontStatus}
      data-render-status={renderStatus}
    >
      <header className="cd-legacy-golden-header">
        <h1>FMAbhaya golden-frame comparison</h1>
        <p>
          Mapping version 3. Unicode and FM columns use CaptionDeck&apos;s shared renderer on the same plain dark frame.
        </p>
      </header>

      <section aria-labelledby="golden-sentences-heading">
        <h2 id="golden-sentences-heading">Ten owner-approved sentences</h2>
        <div className="cd-legacy-golden-list">
          {LEGACY_GOLDEN_SENTENCES.map((sentence) => (
            <article className="cd-legacy-golden-row" key={sentence.id}>
              <h3>Sentence {sentence.id}</h3>
              <p lang="si">{sentence.unicode}</p>
              <div className="cd-legacy-golden-pair">
                <figure>
                  <SharedRendererCanvas
                    id={`sentence-${sentence.id}-unicode`}
                    text={sentence.unicode}
                    mode="unicode"
                    ready={fontStatus === "loaded"}
                    onRendered={onRendered}
                  />
                  <figcaption>Unicode — Noto Sans Sinhala + Inter</figcaption>
                </figure>
                <figure>
                  <SharedRendererCanvas
                    id={`sentence-${sentence.id}-fm`}
                    text={sentence.unicode}
                    mode="fm-abhaya"
                    ready={fontStatus === "loaded"}
                    onRendered={onRendered}
                  />
                  <figcaption>FM Abhaya + Inter — shared renderer</figcaption>
                </figure>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="prejoined-heading">
        <h2 id="prejoined-heading">Unapproved pre-joined candidates</h2>
        <p>
          Left: current overlay-mark rendering. Right: raw candidate glyph for visual comparison only; no candidate is approved.
        </p>
        <div className="cd-legacy-golden-list">
          {PREJOINED_CANDIDATES.map((candidate) => (
            <article className="cd-legacy-golden-row" key={candidate.key}>
              <h3><span lang="si">{candidate.unicode}</span> / key {candidate.key}</h3>
              <div className="cd-legacy-golden-pair">
                <figure>
                  <SharedRendererCanvas
                    id={`candidate-${candidate.key}-overlay`}
                    text={candidate.unicode}
                    mode="fm-abhaya"
                    ready={fontStatus === "loaded"}
                    onRendered={onRendered}
                  />
                  <figcaption>Current default — Unicode converted to plain overlay marks</figcaption>
                </figure>
                <figure>
                  <CandidateGlyphCanvas
                    id={`candidate-${candidate.key}-prejoined`}
                    candidate={candidate.key}
                    ready={fontStatus === "loaded"}
                    onRendered={onRendered}
                  />
                  <figcaption>Candidate pre-joined FM key {candidate.key} — not approved</figcaption>
                </figure>
              </div>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}
