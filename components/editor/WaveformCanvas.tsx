"use client";

import React, { useEffect, useRef, useState } from "react";

import type { SilenceRegion, WaveformPeaks } from "@/lib/media/waveform";

export type VisiblePeakRange = Readonly<{ start: number; end: number }>;

export function visiblePeakRange(
  peaks: Pick<WaveformPeaks, "durationMs" | "bucketCount">,
  scrollLeftPx: number,
  viewportWidthPx: number,
  pixelsPerMs: number,
): VisiblePeakRange {
  const startMs = Math.max(0, scrollLeftPx / pixelsPerMs);
  const endMs = Math.min(
    peaks.durationMs,
    (scrollLeftPx + viewportWidthPx) / pixelsPerMs,
  );
  return {
    start: Math.max(0, Math.floor(startMs / peaks.durationMs * peaks.bucketCount) - 1),
    end: Math.min(
      peaks.bucketCount,
      Math.ceil(endMs / peaks.durationMs * peaks.bucketCount) + 1,
    ),
  };
}

export function WaveformCanvas({
  peaks,
  silenceRegions,
  scrollLeftPx,
  viewportWidthPx,
  pixelsPerMs,
}: Readonly<{
  peaks: WaveformPeaks;
  silenceRegions: readonly SilenceRegion[];
  scrollLeftPx: number;
  viewportWidthPx: number;
  pixelsPerMs: number;
}>) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [themeVersion, setThemeVersion] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || viewportWidthPx <= 0) return;
    const ratio = window.devicePixelRatio || 1;
    const height = 44;
    canvas.width = Math.max(1, Math.round(viewportWidthPx * ratio));
    canvas.height = Math.round(height * ratio);
    canvas.style.setProperty("--cd-waveform-left", `${scrollLeftPx}px`);
    canvas.style.setProperty("--cd-waveform-width", `${viewportWidthPx}px`);
    const context = canvas.getContext("2d");
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, viewportWidthPx, height);

    const styles = getComputedStyle(canvas);
    const waveformColor = styles.getPropertyValue("--accent").trim();
    const silenceColor = styles.getPropertyValue("--warning-wash").trim();
    for (const region of silenceRegions) {
      const x = region.startMs * pixelsPerMs - scrollLeftPx;
      const width = (region.endMs - region.startMs) * pixelsPerMs;
      if (x + width < 0 || x > viewportWidthPx) continue;
      context.fillStyle = silenceColor;
      context.fillRect(x, 0, width, height);
    }

    const range = visiblePeakRange(peaks, scrollLeftPx, viewportWidthPx, pixelsPerMs);
    const middle = height / 2;
    context.strokeStyle = waveformColor;
    context.lineWidth = 1;
    context.beginPath();
    for (let bucket = range.start; bucket < range.end; bucket += 1) {
      const timeMs = bucket / peaks.bucketCount * peaks.durationMs;
      const x = timeMs * pixelsPerMs - scrollLeftPx;
      const minimum = peaks.values[bucket * 2];
      const maximum = peaks.values[bucket * 2 + 1];
      context.moveTo(x, middle - maximum * middle);
      context.lineTo(x, middle - minimum * middle);
    }
    context.stroke();

    const observer = new MutationObserver(() => setThemeVersion((value) => value + 1));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, [peaks, pixelsPerMs, scrollLeftPx, silenceRegions, themeVersion, viewportWidthPx]);

  return (
    <canvas
      ref={canvasRef}
      className="cd-timeline-waveform"
      role="img"
      aria-label={`Audio waveform with ${silenceRegions.length} silence regions`}
      data-pixels-per-ms={pixelsPerMs}
    />
  );
}
