export const EXPORT_RESOLUTIONS = ["original", "1080p", "720p"] as const;
export type ExportResolution = typeof EXPORT_RESOLUTIONS[number];

export const EXPORT_QUALITIES = ["high", "medium", "low"] as const;
export type ExportQuality = typeof EXPORT_QUALITIES[number];

export type ExportSettings = Readonly<{
  resolution: ExportResolution;
  quality: ExportQuality;
}>;

export type ExportDimensions = Readonly<{
  width: number;
  height: number;
  scale: number;
}>;

export const DEFAULT_EXPORT_SETTINGS: ExportSettings = Object.freeze({
  resolution: "original",
  quality: "high",
});

export const EXPORT_SETTINGS_STORAGE_KEY = "captiondeck-export-settings-v1";

const SHORT_SIDE_BY_RESOLUTION: Readonly<Record<Exclude<ExportResolution, "original">, number>> = {
  "1080p": 1080,
  "720p": 720,
};

const BASE_PIXELS = 1080 * 1920;
const BASE_BITRATE: Readonly<Record<ExportQuality, number>> = {
  high: 12_000_000,
  medium: 8_000_000,
  low: 4_000_000,
};
const ESTIMATED_AUDIO_BITRATE = 192_000;

function roundEven(value: number): number {
  return Math.max(2, Math.round(value / 2) * 2);
}

export function computeExportDimensions(
  sourceWidth: number,
  sourceHeight: number,
  resolution: ExportResolution,
): ExportDimensions {
  if (!(sourceWidth > 0) || !(sourceHeight > 0)) {
    return { width: 2, height: 2, scale: 1 };
  }
  const requestedShortSide = resolution === "original"
    ? Math.min(sourceWidth, sourceHeight)
    : SHORT_SIDE_BY_RESOLUTION[resolution];
  const scale = Math.min(1, requestedShortSide / Math.min(sourceWidth, sourceHeight));
  return {
    width: roundEven(sourceWidth * scale),
    height: roundEven(sourceHeight * scale),
    scale,
  };
}

export function exportResolutionAvailable(
  sourceWidth: number,
  sourceHeight: number,
  resolution: ExportResolution,
): boolean {
  return resolution === "original" ||
    Math.min(sourceWidth, sourceHeight) >= SHORT_SIDE_BY_RESOLUTION[resolution];
}

export function bitrateForExport(
  width: number,
  height: number,
  quality: ExportQuality,
): number {
  return Math.round(BASE_BITRATE[quality] * width * height / BASE_PIXELS);
}

export function estimateExportBytes(
  width: number,
  height: number,
  durationSeconds: number,
  quality: ExportQuality,
): number {
  if (!(durationSeconds > 0)) return 0;
  return Math.round(
    (bitrateForExport(width, height, quality) + ESTIMATED_AUDIO_BITRATE) * durationSeconds / 8,
  );
}

export function formatEstimatedBytes(bytes: number): string {
  if (bytes < 1_000_000) return `${Math.max(0.1, bytes / 1_000).toFixed(1)} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

export function parseStoredExportSettings(value: string | null): ExportSettings {
  if (!value) return DEFAULT_EXPORT_SETTINGS;
  try {
    const parsed = JSON.parse(value) as Partial<ExportSettings>;
    if (
      EXPORT_RESOLUTIONS.includes(parsed.resolution as ExportResolution) &&
      EXPORT_QUALITIES.includes(parsed.quality as ExportQuality)
    ) {
      return { resolution: parsed.resolution!, quality: parsed.quality! };
    }
  } catch {
    // Storage is optional; malformed or blocked values use safe defaults.
  }
  return DEFAULT_EXPORT_SETTINGS;
}
