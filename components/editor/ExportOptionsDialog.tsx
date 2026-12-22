"use client";

import { useMemo, useState } from "react";

import { Button } from "@/components/ui/Button";
import { ModalDialog } from "@/components/ui/ModalDialog";
import {
  DEFAULT_CUSTOM_KEY_COLOR,
  DEFAULT_EXPORT_SETTINGS,
  EXPORT_QUALITIES,
  EXPORT_RESOLUTIONS,
  EXPORT_SETTINGS_STORAGE_KEY,
  bitrateForExport,
  computeExportDimensions,
  estimateExportBytes,
  exportKeyColor,
  exportResolutionOffered,
  formatEstimatedBytes,
  parseStoredExportSettings,
  type ExportKind,
  type ExportQuality,
  type ExportResolution,
  type ExportSettings,
} from "@/lib/export/exportOptions";

const RESOLUTION_LABELS: Readonly<Record<ExportResolution, string>> = {
  original: "Original",
  "1080p": "1080p",
  "720p": "720p",
};

const KIND_OPTIONS: ReadonlyArray<Readonly<{ kind: ExportKind; label: string; help: string }>> = [
  { kind: "video", label: "Video with captions", help: "The normal export." },
  { kind: "green", label: "Green screen", help: "Captions on green, to key out." },
  { kind: "blue", label: "Blue screen", help: "Captions on blue, to key out." },
  { kind: "custom", label: "Custom colour", help: "Pick a colour that is not in your captions." },
  { kind: "transparent", label: "Transparent", help: "WebM with a see-through background." },
];

const QUALITY_LABELS: Readonly<Record<ExportQuality, string>> = {
  high: "High",
  medium: "Medium",
  low: "Low",
};

export function ExportOptionsDialog({
  isOpen,
  sourceWidth,
  sourceHeight,
  durationSeconds,
  onClose,
  onExport,
  extra,
  captionsOnlyOptions = false,
}: Readonly<{
  /** Extra ways to get the captions out, shown above the dialog buttons. */
  extra?: React.ReactNode;
  /** Offer green screen, blue screen, custom colour and transparent exports. */
  captionsOnlyOptions?: boolean;
  isOpen: boolean;
  sourceWidth: number;
  sourceHeight: number;
  durationSeconds: number;
  onClose: () => void;
  onExport: (settings: ExportSettings) => void;
}>) {
  const [settings, setSettings] = useState<ExportSettings>(() => {
    try {
      return parseStoredExportSettings(localStorage.getItem(EXPORT_SETTINGS_STORAGE_KEY));
    } catch {
      return DEFAULT_EXPORT_SETTINGS;
    }
  });
  const effectiveSettings = exportResolutionOffered(sourceWidth, sourceHeight, settings.resolution)
    ? settings
    : { ...settings, resolution: "original" as const };

  const kind = effectiveSettings.kind ?? "video";
  const offeredResolutions = EXPORT_RESOLUTIONS.filter((resolution) => exportResolutionOffered(sourceWidth, sourceHeight, resolution));
  const dimensions = useMemo(
    () => computeExportDimensions(sourceWidth, sourceHeight, effectiveSettings.resolution),
    [effectiveSettings.resolution, sourceHeight, sourceWidth],
  );
  const estimatedBytes = estimateExportBytes(
    dimensions.width,
    dimensions.height,
    durationSeconds,
    effectiveSettings.quality,
  );
  const bitrateMbps = bitrateForExport(
    dimensions.width,
    dimensions.height,
    effectiveSettings.quality,
  ) / 1_000_000;

  function confirm() {
    try {
      localStorage.setItem(EXPORT_SETTINGS_STORAGE_KEY, JSON.stringify(effectiveSettings));
    } catch {
      // Export remains available when storage is blocked.
    }
    onExport(effectiveSettings);
  }

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      title={captionsOnlyOptions ? "Export" : "Export MP4"}
      className="cd-export-options-dialog"
    >

      {captionsOnlyOptions && (
        <fieldset className="cd-export-options-group">
          <legend>What to export</legend>
          <div className="cd-export-options-grid">
            {KIND_OPTIONS.map((option) => (
              <label key={option.kind} className="cd-export-option">
                <input type="radio" name="export-kind" value={option.kind} checked={kind === option.kind}
                  onChange={() => setSettings((current) => ({ ...current, kind: option.kind === "video" ? undefined : option.kind }))} />
                <span className="cd-export-option-copy">
                  <strong>{option.label}</strong>
                  <small>{option.help}</small>
                </span>
              </label>
            ))}
          </div>
          {kind === "custom" && (
            <label className="cd-export-key-color">
              <span>Key colour</span>
              <input type="color" value={exportKeyColor(effectiveSettings) ?? DEFAULT_CUSTOM_KEY_COLOR}
                onChange={(event) => setSettings((current) => ({ ...current, keyColor: event.target.value }))} />
            </label>
          )}
          {kind !== "video" && (
            <label className="cd-export-sound">
              <input type="checkbox" checked={effectiveSettings.withSound === true}
                onChange={(event) => setSettings((current) => ({ ...current, withSound: event.target.checked }))} />
              <span>Keep the original sound</span>
            </label>
          )}
          {kind === "transparent" && (
            <p className="cd-export-options-helper" role="note">
              WebM with transparency. Not every editor reads the transparent part of a WebM file, so test it in yours first. Green screen works everywhere.
            </p>
          )}
        </fieldset>
      )}

      <fieldset className="cd-export-options-group">
        <legend>Resolution</legend>
        {offeredResolutions.length === 1 ? (
          // Nothing to choose: say the size instead of showing one option that cannot change.
          <p className="cd-export-options-size">
            Original size, <strong>{dimensions.width} × {dimensions.height}</strong>. Smaller sizes appear only for bigger videos; CaptionDeck never upscales.
          </p>
        ) : (
        <>
        <p className="cd-export-options-helper">Original keeps the size of your video. Smaller sizes are measured on the shorter side; CaptionDeck never upscales.</p>
        <div className="cd-export-options-grid">
          {offeredResolutions.map((resolution) => {
            const optionDimensions = computeExportDimensions(sourceWidth, sourceHeight, resolution);
            return (
              <label key={resolution} className="cd-export-option">
                <input
                  type="radio"
                  name="export-resolution"
                  value={resolution}
                  checked={effectiveSettings.resolution === resolution}
                  onChange={() => setSettings((current) => ({ ...current, resolution }))}
                />
                <span className="cd-export-option-copy">
                  <strong>{RESOLUTION_LABELS[resolution]}</strong>
                  <span>{optionDimensions.width} × {optionDimensions.height}</span>
                </span>
              </label>
            );
          })}
        </div>
        </>
        )}
      </fieldset>

      <fieldset className="cd-export-options-group">
        <legend>Quality</legend>
        <div className="cd-export-options-grid">
          {EXPORT_QUALITIES.map((quality) => (
            <label key={quality} className="cd-export-option">
              <input
                type="radio"
                name="export-quality"
                value={quality}
                checked={effectiveSettings.quality === quality}
                onChange={() => setSettings((current) => ({ ...current, quality }))}
              />
              <span className="cd-export-option-copy">
                <strong>{QUALITY_LABELS[quality]}</strong>
                <span>{(bitrateForExport(dimensions.width, dimensions.height, quality) / 1_000_000).toFixed(1)} Mbps</span>
                <small>{formatEstimatedBytes(estimateExportBytes(
                  dimensions.width,
                  dimensions.height,
                  durationSeconds,
                  quality,
                ))} estimated</small>
              </span>
            </label>
          ))}
        </div>
        <p className="cd-export-estimate" aria-live="polite">
          Estimated size: {formatEstimatedBytes(estimatedBytes)} at {bitrateMbps.toFixed(1)} Mbps
        </p>
      </fieldset>

      <div className="cd-export-format">
        <strong>Format</strong>
        {kind === "transparent"
          ? <><span>WebM (VP9 with transparency, Opus)</span><small>Captions only, no video picture.</small></>
          : <><span>MP4 (H.264, AAC)</span><small>{kind === "video" ? "Works with TikTok, Reels and Shorts." : "Captions only. Remove the colour in your editor."}</small></>}
      </div>

      {extra}

      <div className="cd-dialog-actions">
        <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="button" variant="primary" onClick={confirm}>Export</Button>
      </div>
    </ModalDialog>
  );
}
