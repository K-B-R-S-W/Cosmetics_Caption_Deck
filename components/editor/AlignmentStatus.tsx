"use client";

import type { AlignmentState } from "@/lib/aligner/status";

export function AlignmentStatus({
  state,
  onDismiss,
}: Readonly<{ state: AlignmentState | null; onDismiss?: () => void }>) {
  if (state === "queued" || state === "aligning") {
    return (
      <p className="cd-source-audio-notice" role="status" aria-live="polite">
        Aligning word timings…
      </p>
    );
  }
  if (state === "failed" || state === "expired") {
    return (
      <p className="cd-source-audio-notice" role="status">
        Using the original timing.{" "}
        {onDismiss && (
          <button type="button" className="cd-notice-dismiss" onClick={onDismiss}>
            Dismiss
          </button>
        )}
      </p>
    );
  }
  return null;
}
