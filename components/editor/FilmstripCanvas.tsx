"use client";

import React, { useEffect, useRef } from "react";
import { visibleFrameRange, type Filmstrip } from "@/lib/media/filmstrip";

const HEIGHT = 44;

/** Video pictures behind the waveform, drawn only for the part of the timeline that is on screen. */
export function FilmstripCanvas({
  strip,
  scrollLeftPx,
  viewportWidthPx,
  pixelsPerMs,
}: Readonly<{ strip: Filmstrip; scrollLeftPx: number; viewportWidthPx: number; pixelsPerMs: number }>) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || viewportWidthPx <= 0) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(viewportWidthPx * ratio));
    canvas.height = Math.round(HEIGHT * ratio);
    canvas.style.setProperty("--cd-waveform-left", `${scrollLeftPx}px`);
    canvas.style.setProperty("--cd-waveform-width", `${viewportWidthPx}px`);
    const context = canvas.getContext("2d");
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, viewportWidthPx, HEIGHT);
    const range = visibleFrameRange(strip.frames.length, strip.durationMs, scrollLeftPx, viewportWidthPx, pixelsPerMs);
    const sliceWidth = (strip.durationMs / strip.frames.length) * pixelsPerMs;
    for (let index = range.start; index < range.end; index += 1) {
      const frame = strip.frames[index];
      // Each picture fills its slice; at low zoom the slice is narrower than the picture, so crop the middle.
      const x = index * sliceWidth - scrollLeftPx;
      const naturalWidth = HEIGHT * strip.aspect;
      const sourceWidth = Math.min(frame.width, (sliceWidth / naturalWidth) * frame.width);
      const sourceX = (frame.width - sourceWidth) / 2;
      context.drawImage(frame, sourceX, 0, sourceWidth, frame.height, x, 0, sliceWidth + 0.5, HEIGHT);
    }
  }, [pixelsPerMs, scrollLeftPx, strip, viewportWidthPx]);

  return <canvas ref={canvasRef} className="cd-timeline-filmstrip" aria-hidden="true" />;
}
