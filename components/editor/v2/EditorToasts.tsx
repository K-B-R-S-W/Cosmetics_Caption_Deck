"use client";
import React from "react";
import { Toast, type ToastTone } from "@/components/ui/Toast";
import type { CaptionCommandNotice } from "@/lib/captions/commands";
import type { StoredMediaStatus } from "../useStoredMedia";

const WORKING: Readonly<Record<string, string>> = {
  uploading: "Preparing and uploading audio",
  transcribing: "Transcribing",
  waiting: "Waiting for a transcription slot",
  retrying: "Transcription is taking another attempt",
};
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
}>) {
  const { exportNotice, transcriptionState: state, captionNotice } = props;
  return (
    <>
      {props.exportProgress && <Toast key="export-progress" tone="working" message={props.exportProgress} />}
      {exportNotice && (
        <Toast key={`export:${exportNotice.type}:${exportNotice.message}`}
          {...exportToast(exportNotice.type, exportNotice.message)} onDismiss={props.onDismissExport} />
      )}
      {/* Progress is drawn by the generating card; this only tells screen readers. */}
      <p className="cd-visually-hidden" role="status">{WORKING[state] ?? ""}</p>
      {state === "done" && <Toast key="transcription-done" tone="success" message="Captions ready. Review them before exporting." />}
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
        <Toast key="media-error" tone="error" message={props.storedMedia.message} onDismiss={props.onDismissStoredMedia} />
      )}
      {captionNotice && (
        <Toast key={`caption:${captionNotice.code}`} tone={INFO_NOTICES.has(captionNotice.code) ? "info" : "error"}
          message={captionNotice.message} onDismiss={props.onDismissCaptionNotice} />
      )}
    </>
  );
}
