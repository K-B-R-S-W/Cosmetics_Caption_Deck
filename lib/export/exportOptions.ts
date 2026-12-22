export const EXPORT_RESOLUTIONS = ["original", "1080p", "720p"] as const;
export type ExportResolution = typeof EXPORT_RESOLUTIONS[number];

export const EXPORT_QUALITIES = ["high", "medium", "low"] as const;
export type ExportQuality = typeof EXPORT_QUALITIES[number];

/** What the file contains. "video" is the normal captioned video; the others are captions only. */
export const EXPORT_KINDS = ["video", "green", "blue", "custom", "transparent"] as const;
export type ExportKind = typeof EXPORT_KINDS[number];

export const KEY_COLORS = { green: "#00B140", blue: "#0047BB" } as const;
export const DEFAULT_CUSTOM_KEY_COLOR = "#FF00FF";

export type ExportSettings = Readonly<{
  resolution: ExportResolution;
  quality: ExportQuality;
  /** Missing in settings saved before this existed, which means a normal video. */
  kind?: ExportKind;
  /** Used when kind is "custom". */
  keyColor?: string;
  /** For the captions-only kinds: keep the original sound. */
  withSound?: boolean;
}>;

export function exportKeyColor(settings: ExportSettings): string | null {
  switch (settings.kind) {
    case "green": return KEY_COLORS.green;
    case "blue": return KEY_COLORS.blue;
    case "custom": return /^#[0-9a-f]{6}$/iu.test(settings.keyColor ?? "") ? settings.keyColor! : DEFAULT_CUSTOM_KEY_COLOR;
    default: return null;
  }
}

/** Transparent video is WebM (VP9 with alpha); everything else is MP4. */
export function exportExtension(settings: ExportSettings): "mp4" | "webm" {
  return settings.kind === "transparent" ? "webm" : "mp4";
}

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

/**
 * Sizes worth offering: Original, plus each smaller size. A size equal to the source would be a
 * second Original, and a larger one would upscale, so neither is shown.
 */
export function exportResolutionOffered(
  sourceWidth: number,
  sourceHeight: number,
  resolution: ExportResolution,
): boolean {
  return resolution === "original" ||
    Math.min(sourceWidth, sourceHeight) > SHORT_SIDE_BY_RESOLUTION[resolution];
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
      const kind = EXPORT_KINDS.includes(parsed.kind as ExportKind) ? parsed.kind : undefined;
      return {
        resolution: parsed.resolution!,
        quality: parsed.quality!,
        ...(kind && kind !== "video" ? { kind } : {}),
        ...(typeof parsed.keyColor === "string" && /^#[0-9a-f]{6}$/iu.test(parsed.keyColor) ? { keyColor: parsed.keyColor } : {}),
        ...(parsed.withSound === true ? { withSound: true } : {}),
      };
    }
  } catch {
    // Storage is optional; malformed or blocked values use safe defaults.
  }
  return DEFAULT_EXPORT_SETTINGS;
}
