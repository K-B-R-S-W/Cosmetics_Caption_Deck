"use client";

import { useId, useMemo, useState } from "react";

import { Button } from "@/components/ui/Button";
import { ModalDialog } from "@/components/ui/ModalDialog";
import {
  DEFAULT_EXPORT_SETTINGS,
  EXPORT_QUALITIES,
  EXPORT_RESOLUTIONS,
  EXPORT_SETTINGS_STORAGE_KEY,
  bitrateForExport,
  computeExportDimensions,
  estimateExportBytes,
  exportResolutionAvailable,
  formatEstimatedBytes,
  parseStoredExportSettings,
  type ExportQuality,
  type ExportResolution,
  type ExportSettings,
} from "@/lib/export/exportOptions";

const RESOLUTION_LABELS: Readonly<Record<ExportResolution, string>> = {
  original: "Original",
  "1080p": "1080p",
  "720p": "720p",
};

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
}: Readonly<{
  /** Extra ways to get the captions out, shown above the dialog buttons. */
  extra?: React.ReactNode;
  isOpen: boolean;
  sourceWidth: number;
  sourceHeight: number;
  durationSeconds: number;
  onClose: () => void;
  onExport: (settings: ExportSettings) => void;
}>) {
  const descriptionId = `${useId()}-description`;
  const [settings, setSettings] = useState<ExportSettings>(() => {
    try {
      return parseStoredExportSettings(localStorage.getItem(EXPORT_SETTINGS_STORAGE_KEY));
    } catch {
      return DEFAULT_EXPORT_SETTINGS;
    }
  });
  const effectiveSettings = exportResolutionAvailable(sourceWidth, sourceHeight, settings.resolution)
    ? settings
    : { ...settings, resolution: "original" as const };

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
      title="Export MP4"
      ariaDescribedBy={descriptionId}
      className="cd-export-options-dialog"
    >
      <p id={descriptionId} className="cd-export-options-intro">
        Choose output size and quality. Captions and source audio stay synchronized.
      </p>

      <fieldset className="cd-export-options-group">
        <legend>Resolution</legend>
        <p className="cd-export-options-helper">Resolution labels refer to the shorter side. CaptionDeck never upscales the source.</p>
        <div className="cd-export-options-grid">
          {EXPORT_RESOLUTIONS.map((resolution) => {
            const available = exportResolutionAvailable(sourceWidth, sourceHeight, resolution);
            const optionDimensions = computeExportDimensions(sourceWidth, sourceHeight, resolution);
            return (
              <label key={resolution} className="cd-export-option">
                <input
                  type="radio"
                  name="export-resolution"
                  value={resolution}
                  checked={effectiveSettings.resolution === resolution}
                  disabled={!available}
                  onChange={() => setSettings((current) => ({ ...current, resolution }))}
                />
                <span className="cd-export-option-copy">
                  <strong>{RESOLUTION_LABELS[resolution]}</strong>
                  <span>{optionDimensions.width} × {optionDimensions.height}</span>
                  {!available && <small>Unavailable because this would upscale the source.</small>}
                </span>
              </label>
            );
          })}
        </div>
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
        <span>MP4 (H.264, AAC)</span>
        <small>Works with TikTok, Reels and Shorts.</small>
      </div>

      {extra}

      <div className="cd-dialog-actions">
        <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="button" variant="primary" onClick={confirm}>Export</Button>
      </div>
    </ModalDialog>
  );
}
