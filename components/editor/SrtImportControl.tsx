"use client";

import React, { useRef, useState } from "react";

import { Button } from "@/components/ui/Button";
import { ModalDialog } from "@/components/ui/ModalDialog";
import {
  normalizeSrtCues,
  parseUnicodeSrt,
  srtCuesToCaptionCues,
  type CaptionCue,
  type SrtAdjustment,
  type SrtAdjustmentReason,
} from "@/lib/captions";

type SrtPreview = Readonly<{
  fileName: string;
  cues: readonly CaptionCue[];
  adjustments: readonly SrtAdjustment[];
  adjustedCueCount: number;
}>;

type SrtImportControlProps = Readonly<{
  durationMs: number;
  existingCueCount: number;
  disabled?: boolean;
  onConfirm: (cues: readonly CaptionCue[]) => void;
}>;

const REASON_LABELS: Readonly<Record<SrtAdjustmentReason, string>> = {
  SORTED_BY_START: "sorted by start time",
  CLAMPED_TO_DURATION: "clamped to the video duration",
  OVERLAP_TRIMMED: "trimmed at an overlap boundary",
  SHORT_EXTENDED: "extended to the 300 ms minimum",
  SHORT_MERGED: "merged with a neighboring cue",
};

export function SrtImportControl({
  durationMs,
  existingCueCount,
  disabled = false,
  onConfirm,
}: SrtImportControlProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<SrtPreview | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleFile(file: File | undefined) {
    setErrorMessage(null);
    if (!file) return;
    if (!file.name.toLocaleLowerCase().endsWith(".srt")) {
      setErrorMessage("Choose a file with the .srt extension.");
      return;
    }
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      setErrorMessage("This SRT file could not be read. Choose it again.");
      return;
    }
    const parsed = parseUnicodeSrt(bytes);
    if (!parsed.ok) {
      setErrorMessage(parsed.error.message);
      return;
    }
    const normalized = normalizeSrtCues(parsed.cues, durationMs);
    if (!normalized.ok) {
      setErrorMessage(normalized.error.message);
      return;
    }
    setPreview({
      fileName: file.name,
      cues: srtCuesToCaptionCues(normalized.cues),
      adjustments: normalized.adjustments,
      adjustedCueCount: normalized.adjustedCueCount,
    });
  }

  function closePreview() {
    setPreview(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  return (
    <>
      <input
        ref={inputRef}
        className="cd-srt-file-input"
        type="file"
        accept=".srt"
        aria-label="Choose Unicode SRT file"
        onChange={(event) => void handleFile(event.target.files?.[0])}
      />
      <Button
        size="sm"
        variant="secondary"
        disabled={disabled || durationMs <= 0}
        onClick={() => inputRef.current?.click()}
      >
        Import Unicode SRT
      </Button>
      {errorMessage && <p className="cd-panel-desc" role="alert">{errorMessage}</p>}
      <ModalDialog
        isOpen={preview !== null}
        onClose={closePreview}
        title="Preview Unicode SRT import"
      >
        {preview && (
          <div className="cd-srt-preview">
            <p><strong>{preview.cues.length}</strong> cues in {preview.fileName}</p>
            <p>
              <strong>{preview.adjustedCueCount}</strong> cues adjusted during timing normalization.
            </p>
            {preview.adjustments.length > 0 && (
              <ul className="cd-srt-adjustments" aria-label="Timing adjustments">
                {preview.adjustments.map((adjustment) => (
                  <li key={adjustment.sourceIndex}>
                    Cue {adjustment.sourceIndex}: {adjustment.reasons
                      .map((reason) => REASON_LABELS[reason])
                      .join(", ")}
                  </li>
                ))}
              </ul>
            )}
            <ol className="cd-srt-cue-preview" aria-label="First imported cues">
              {preview.cues.slice(0, 5).map((cue) => (
                <li key={cue.id}>{cue.text}</li>
              ))}
            </ol>
            {existingCueCount > 0 && (
              <p className="cd-panel-desc">
                Replace all {existingCueCount} existing captions with this import?
              </p>
            )}
            <div className="cd-dialog-actions">
              <Button variant="secondary" onClick={closePreview}>Cancel</Button>
              <Button
                variant="primary"
                onClick={() => {
                  onConfirm(preview.cues);
                  closePreview();
                }}
              >
                {existingCueCount > 0 ? "Replace existing captions" : "Import captions"}
              </Button>
            </div>
          </div>
        )}
      </ModalDialog>
    </>
  );
}
