"use client";

import { useEffect, useRef, useState } from "react";

import type { AlignmentState } from "@/lib/aligner/status";

export function formatAlignmentElapsed(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1_000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function AlignmentBannerTimer() {
  const startedAtRef = useRef<number | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    startedAtRef.current = Date.now();
    const interval = window.setInterval(() => {
      const startedAt = startedAtRef.current ?? Date.now();
      setElapsedMs(Date.now() - startedAt);
    }, 1_000);
    return () => window.clearInterval(interval);
  }, []);

  return (
    <span className="cd-alignment-banner-timer" aria-hidden="true">
      {formatAlignmentElapsed(elapsedMs)}
    </span>
  );
}

export function AlignmentBanner({
  state,
  exportUnlocked = false,
  onExportWithoutTiming,
}: Readonly<{
  state: AlignmentState | null;
  exportUnlocked?: boolean;
  /** Omit when export is unavailable for another reason. */
  onExportWithoutTiming?: () => void;
}>) {
  const active = state === "queued" || state === "aligning";
  if (!active) return null;

  return (
    <div className="cd-alignment-banner" data-testid="alignment-banner">
      <p
        className="cd-alignment-banner-steps"
        role="status"
        aria-live="polite"
      >
        <span>Transcribed ✓</span>
        <span aria-hidden="true">→</span>
        <span>Aligning word timing…</span>
        <span aria-hidden="true">→</span>
        <span>Ready</span>
      </p>
      <p className="cd-alignment-banner-copy">
        {exportUnlocked
          ? "You can export now. Word timing will still be applied if it finishes."
          : "You can keep editing text and style. Export unlocks when timing is ready."}
      </p>
      {!exportUnlocked && onExportWithoutTiming && (
        <button
          type="button"
          className="cd-alignment-banner-skip"
          onClick={onExportWithoutTiming}
        >
          Export without word timing
        </button>
      )}
      <AlignmentBannerTimer />
    </div>
  );
}
