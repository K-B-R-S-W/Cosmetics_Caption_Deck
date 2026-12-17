"use client";

import React, { useRef, useState } from "react";

import { Button } from "@/components/ui/Button";
import { ModalDialog } from "@/components/ui/ModalDialog";
import {
  normalizeSrtCues,
  parseLegacyFmSrt,
  parseUnicodeSrt,
  srtCuesToCaptionCues,
  type CaptionCue,
  type ParsedSrtCue,
  type SrtAdjustment,
  type SrtAdjustmentReason,
} from "@/lib/captions";

type SrtPreview = Readonly<{
  fileName: string;
  cues: readonly CaptionCue[];
  adjustments: readonly SrtAdjustment[];
  adjustedCueCount: number;
  sourceMode: "unicode" | "legacy-fm";
  legacyWarningCount: number;
  legacyOriginalTexts: readonly string[];
}>;

type SrtImportControlProps = Readonly<{
  durationMs: number;
  existingCueCount: number;
  disabled?: boolean;
  documentOnly?: boolean;
  buttonLabel?: string;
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
  documentOnly = false,
  buttonLabel = "Import SRT",
  onConfirm,
}: SrtImportControlProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<SrtPreview | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [sourceMode, setSourceMode] = useState<"unicode" | "legacy-fm">("unicode");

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
    let parsedCues: readonly ParsedSrtCue[];
    let legacySource: CaptionCue["legacyImportSource"];
    let legacyWarningCount = 0;
    let legacyOriginalTexts: readonly string[] = [];
    if (sourceMode === "legacy-fm") {
      const parsed = parseLegacyFmSrt(bytes);
      if (!parsed.ok) {
        setErrorMessage(parsed.error.message);
        return;
      }
      parsedCues = parsed.cues;
      legacySource = parsed.source;
      legacyWarningCount = parsed.warnings.length;
      legacyOriginalTexts = parsed.originalCues.map((cue) => cue.text);
    } else {
      const parsed = parseUnicodeSrt(bytes);
      if (!parsed.ok) {
        setErrorMessage(parsed.error.message);
        return;
      }
      parsedCues = parsed.cues;
    }
    const normalized = normalizeSrtCues(parsedCues, documentOnly ? Math.max(durationMs,...parsedCues.map(cue=>cue.endMs)) : durationMs);
    if (!normalized.ok) {
      setErrorMessage(normalized.error.message);
      return;
    }
    setPreview({
      fileName: file.name,
      cues: srtCuesToCaptionCues(
        normalized.cues,
        undefined,
        legacySource,
      ),
      adjustments: normalized.adjustments,
      adjustedCueCount: normalized.adjustedCueCount,
      sourceMode,
      legacyWarningCount,
      legacyOriginalTexts,
    });
  }

  function closePreview() {
    setPreview(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  return (
    <>
      <fieldset className="cd-srt-source-mode">
        <legend>SRT source encoding</legend>
        <label>
          <input
            type="radio"
            name="srt-source-mode"
            checked={sourceMode === "unicode"}
            onChange={() => setSourceMode("unicode")}
          />
          Unicode
        </label>
        <label>
          <input
            type="radio"
            name="srt-source-mode"
            aria-label="Legacy FM, FM Abhaya"
            checked={sourceMode === "legacy-fm"}
            onChange={() => setSourceMode("legacy-fm")}
          />
          <span>Legacy FM</span>
          <small>FM Abhaya</small>
        </label>
      </fieldset>
      <input
        ref={inputRef}
        className="cd-srt-file-input"
        type="file"
        accept=".srt"
        aria-label="Choose SRT file"
        onChange={(event) => void handleFile(event.target.files?.[0])}
      />
      <Button
        size="sm"
        variant="secondary"
        disabled={disabled || durationMs <= 0}
        onClick={() => inputRef.current?.click()}
      >
        {buttonLabel}
      </Button>
      {errorMessage && <p className="cd-panel-desc" role="alert">{errorMessage}</p>}
      <ModalDialog
        isOpen={preview !== null}
        onClose={closePreview}
        title={`Preview ${preview?.sourceMode === "legacy-fm" ? "Legacy / FM" : "Unicode"} SRT import`}
      >
        {preview && (
          <div className="cd-srt-preview">
            <p><strong>{preview.cues.length}</strong> cues in {preview.fileName}</p>
            <p>
              Source: {preview.sourceMode === "legacy-fm"
                ? "FM Abhaya, converted to Unicode with mapping version 7"
                : "Unicode UTF-8"}
            </p>
            {preview.legacyWarningCount > 0 && (
              <div className="cd-caption-limit-warning" role="alert">
                <p>{preview.legacyWarningCount} legacy sequence warning(s). Correct the source before importing.</p>
                <p>Original legacy text: {preview.legacyOriginalTexts.join(" / ")}</p>
              </div>
            )}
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
                disabled={preview.legacyWarningCount > 0}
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
