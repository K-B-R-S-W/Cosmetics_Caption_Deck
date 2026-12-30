"use client";
import React, { useEffect, useState } from "react";
import { Toast, type ToastTone } from "@/components/ui/Toast";
import { CaptionProgressMessage, generatingStep, stepLabel, type GeneratingStep } from "./CaptionProgress";

/** Word timing reports in after its first check; wait this long before calling the run finished. */
export const SETTLE_MS = 2500;
import type { CaptionCommandNotice } from "@/lib/captions/commands";
import type { StoredMediaStatus } from "../useStoredMedia";

const INFO_NOTICES: ReadonlySet<string> = new Set([
  "RANGE_TIMING_APPLIED",
  "RANGE_TIMING_RESET",
  "WORD_TIMING_RESET_AFTER_TEXT_EDIT",
]);

function exportToast(type: "success" | "warning" | "error", message: string) {
  // A finished export with a caveat (audio could not be converted) must not slip past.
  const caveat = type === "warning" && message.startsWith("Export finished");
  return {
    tone: type as ToastTone,
    sticky: caveat,
    message: type === "success" && message.startsWith("Export finished") ? "Video exported" : message,
  };
}

/** The new editor's notifications. Things that need a decision stay as banners instead. */
export function EditorToasts(props: Readonly<{
  exportNotice: Readonly<{ type: "success" | "warning" | "error"; message: string }> | null;
  onDismissExport: () => void;
  exportProgress: string | null;
  transcriptionState: string;
  transcriptionError: React.ReactNode;
  onRetryTranscription: (() => void) | null;
  lookupFailed: boolean;
  onRetryLookup: () => void;
  timingFailed: boolean;
  onDismissTiming: () => void;
  captionNotice: CaptionCommandNotice | null;
  onDismissCaptionNotice: () => void;
  storedMedia: StoredMediaStatus;
  onDismissStoredMedia: () => void;
  alignmentInProgress: boolean;
  /** The person chose to export before word timing finished. */
  exportUnlocked: boolean;
  /** Null when there is nothing to cancel. */
  onCancelTranscription: (() => void) | null;
  /** Null when exporting is not possible yet for another reason. */
  onExportWithoutTiming: (() => void) | null;
}>) {
  const { exportNotice, transcriptionState: state, captionNotice } = props;
  const live = generatingStep(state, props.alignmentInProgress);
  // One notification follows the whole run and turns into "Captions ready" at its end.
  // When captions are written it holds its last step briefly, so word timing starting a
  // moment later carries on in it instead of flashing "ready" first. A new run gets a new
  // key, so it shows again even after the last one was closed.
  const [seen, setSeen] = useState<{ live: GeneratingStep | null; held: GeneratingStep | null; run: number; finished: boolean }>(
    { live, held: null, run: 0, finished: false });
  if (seen.live !== live) {
    const ended = live === null && state !== "failed" && state !== "cancelled";
    const fresh = seen.live === null && seen.held === null && !seen.finished;
    setSeen({
      live,
      // Only writing captions is followed by word timing; anything else finishes straight away.
      held: ended && seen.live === 1 ? 1 : null,
      run: fresh ? seen.run + 1 : seen.run,
      finished: ended && seen.live !== 1,
    });
  }
  const holding = seen.held !== null;
  useEffect(() => {
    if (!holding) return;
    const timer = setTimeout(() => setSeen((current) =>
      current.held === null ? current : { ...current, held: null, finished: true }), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [holding]);
  const step = live ?? seen.held;
  const progressAction = live === null ? undefined
    : live < 2
      ? props.onCancelTranscription ? { label: "Cancel", quiet: true, onClick: props.onCancelTranscription } : undefined
      : !props.exportUnlocked && props.onExportWithoutTiming
        ? { label: "Export without word timing", onClick: props.onExportWithoutTiming } : undefined;
  // The finished progress notification already says this.
  const shownExportNotice = exportNotice?.message === "Word timing ready" ? null : exportNotice;
  return (
    <>
      {step !== null ? (
        <Toast key={`captions:${seen.run}`} testId="caption-progress" tone="working"
          message={<CaptionProgressMessage step={step} label={stepLabel(state, step, props.exportUnlocked)} />}
          action={progressAction} />
      ) : seen.finished && (
        <Toast key={`captions:${seen.run}`} testId="caption-progress" tone="success"
          message="Captions ready. Review them before exporting."
          onDismiss={() => setSeen((current) => ({ ...current, finished: false }))} />
      )}
      {props.exportProgress && <Toast key="export-progress" tone="working" message={props.exportProgress} />}
      {shownExportNotice && (
        <Toast key={`export:${shownExportNotice.type}:${shownExportNotice.message}`}
          {...exportToast(shownExportNotice.type, shownExportNotice.message)} onDismiss={props.onDismissExport} />
      )}
      {state === "cancelled" && <Toast key="transcription-cancelled" tone="info" message="Transcription cancelled" />}
      {state === "failed" && (
        <Toast key="transcription-failed" tone="error" message={props.transcriptionError || "Transcription failed"}
          action={props.onRetryTranscription ? { label: "Try again", onClick: props.onRetryTranscription } : undefined} />
      )}
      {props.lookupFailed && (
        <Toast key="lookup-failed" tone="error" message="Couldn't check transcription status"
          action={{ label: "Try again", onClick: props.onRetryLookup }} />
      )}
      {props.timingFailed && (
        <Toast key="timing-failed" tone="info" message="Using the original timing" onDismiss={props.onDismissTiming} />
      )}
      {props.storedMedia.phase === "saving" && (
        <Toast key="media-saving" tone="working" message={`Saving your video ${Math.round(props.storedMedia.progress * 100)}%`} />
      )}
      {props.storedMedia.phase === "restoring" && (
        <Toast key="media-restoring" tone="working" message={`Loading your saved video ${Math.round(props.storedMedia.progress * 100)}%`} />
      )}
      {props.storedMedia.phase === "saved" && (
        <Toast key="media-saved" tone="success" message="Video saved for 14 days" onDismiss={props.onDismissStoredMedia} />
      )}
      {props.storedMedia.phase === "error" && (
        <Toast key="media-error" tone="error" message={props.storedMedia.message}
          action={{ label: "Try again", onClick: props.storedMedia.retry }} onDismiss={props.onDismissStoredMedia} />
      )}
      {captionNotice && (
        <Toast key={`caption:${captionNotice.code}`} tone={INFO_NOTICES.has(captionNotice.code) ? "info" : "error"}
          message={captionNotice.message} onDismiss={props.onDismissCaptionNotice} />
      )}
    </>
  );
}
