export type OutputRatio = "9:16" | "1:1" | "16:9";

export type NormalizedRect = Readonly<{
  left: number;
  top: number;
  right: number;
  bottom: number;
}>;

export type SafeZoneDefinition = Readonly<{
  ratio: OutputRatio;
  rect: NormalizedRect;
  approval: "existing" | "proposed";
  label: string;
}>;

// This is the established Phase 2 mobile safe area and must remain unchanged.
export const SAFE_ZONE_9_16: SafeZoneDefinition = {
  ratio: "9:16",
  rect: { left: 0.04, top: 0.08, right: 0.86, bottom: 0.78 },
  approval: "existing",
  label: "TikTok / Shorts / Reels Safe Area",
};

// Proposed for owner review: symmetric title-safe inset for square output.
export const PROPOSED_SAFE_ZONE_1_1: SafeZoneDefinition = {
  ratio: "1:1",
  rect: { left: 0.08, top: 0.1, right: 0.92, bottom: 0.9 },
  approval: "proposed",
  label: "Proposed 1:1 Safe Area",
};

// Proposed for owner review: conventional title-safe inset for landscape output.
export const PROPOSED_SAFE_ZONE_16_9: SafeZoneDefinition = {
  ratio: "16:9",
  rect: { left: 0.05, top: 0.08, right: 0.95, bottom: 0.92 },
  approval: "proposed",
  label: "Proposed 16:9 Safe Area",
};

export const SAFE_ZONE_SNAP_THRESHOLD_NORMALIZED = 0.025;

const SAFE_ZONES: Record<OutputRatio, SafeZoneDefinition> = {
  "9:16": SAFE_ZONE_9_16,
  "1:1": PROPOSED_SAFE_ZONE_1_1,
  "16:9": PROPOSED_SAFE_ZONE_16_9,
};

export function classifyOutputRatio(width: number, height: number): OutputRatio {
  const ratio = width / height;
  const candidates = [
    ["9:16", 9 / 16],
    ["1:1", 1],
    ["16:9", 16 / 9],
  ] as const;
  return candidates.reduce((best, candidate) =>
    Math.abs(candidate[1] - ratio) < Math.abs(best[1] - ratio)
      ? candidate
      : best
  )[0];
}

export function getSafeZone(width: number, height: number): SafeZoneDefinition {
  return SAFE_ZONES[classifyOutputRatio(width, height)];
}

export type CaptionVisualMetrics = Readonly<{
  contentWidth: number;
  contentHeight: number;
  backgroundPaddingX: number;
  backgroundPaddingY: number;
  outlineWidth: number;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
}>;

export type PlacementOptions = Readonly<{
  x: number;
  y: number;
  clampToFrame: boolean;
  snapToSafeZone: boolean;
}>;

export type PixelRect = Readonly<{
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}>;

export type CaptionPlacementResult = Readonly<{
  centerX: number;
  centerY: number;
  bounds: PixelRect;
  safeZone: SafeZoneDefinition;
  outsideSafeZone: boolean;
  snapped: boolean;
}>;

function nearestSnap(value: number, targets: readonly number[], threshold: number) {
  const target = targets.reduce((nearest, candidate) =>
    Math.abs(candidate - value) < Math.abs(nearest - value) ? candidate : nearest
  );
  return Math.abs(target - value) <= threshold ? target : value;
}

function clampCenter(value: number, before: number, after: number, size: number) {
  if (before + after >= size) return size / 2;
  return Math.min(size - after, Math.max(before, value));
}

export function placeCaptionBox(
  frameWidth: number,
  frameHeight: number,
  metrics: CaptionVisualMetrics,
  options: PlacementOptions,
): CaptionPlacementResult {
  const outline = Math.max(0, metrics.outlineWidth / 2);
  const shadowLeft = Math.max(0, metrics.shadowBlur - metrics.shadowOffsetX);
  const shadowRight = Math.max(0, metrics.shadowBlur + metrics.shadowOffsetX);
  const shadowTop = Math.max(0, metrics.shadowBlur - metrics.shadowOffsetY);
  const shadowBottom = Math.max(0, metrics.shadowBlur + metrics.shadowOffsetY);
  const beforeX = metrics.contentWidth / 2 + metrics.backgroundPaddingX +
    Math.max(outline, shadowLeft);
  const afterX = metrics.contentWidth / 2 + metrics.backgroundPaddingX +
    Math.max(outline, shadowRight);
  const beforeY = metrics.contentHeight / 2 + metrics.backgroundPaddingY +
    Math.max(outline, shadowTop);
  const afterY = metrics.contentHeight / 2 + metrics.backgroundPaddingY +
    Math.max(outline, shadowBottom);
  const safeZone = getSafeZone(frameWidth, frameHeight);
  const safe = {
    left: safeZone.rect.left * frameWidth,
    top: safeZone.rect.top * frameHeight,
    right: safeZone.rect.right * frameWidth,
    bottom: safeZone.rect.bottom * frameHeight,
  };
  let centerX = options.x * frameWidth;
  let centerY = options.y * frameHeight;
  const originalX = centerX;
  const originalY = centerY;

  if (options.snapToSafeZone) {
    centerX = nearestSnap(centerX, [
      safe.left + beforeX,
      (safe.left + safe.right) / 2,
      safe.right - afterX,
    ], frameWidth * SAFE_ZONE_SNAP_THRESHOLD_NORMALIZED);
    centerY = nearestSnap(centerY, [
      safe.top + beforeY,
      (safe.top + safe.bottom) / 2,
      safe.bottom - afterY,
    ], frameHeight * SAFE_ZONE_SNAP_THRESHOLD_NORMALIZED);
  }
  const snapped = centerX !== originalX || centerY !== originalY;

  if (options.clampToFrame) {
    centerX = clampCenter(centerX, beforeX, afterX, frameWidth);
    centerY = clampCenter(centerY, beforeY, afterY, frameHeight);
  }

  const bounds = {
    left: centerX - beforeX,
    top: centerY - beforeY,
    right: centerX + afterX,
    bottom: centerY + afterY,
    width: beforeX + afterX,
    height: beforeY + afterY,
  };
  return {
    centerX,
    centerY,
    bounds,
    safeZone,
    outsideSafeZone: bounds.left < safe.left || bounds.right > safe.right ||
      bounds.top < safe.top || bounds.bottom > safe.bottom,
    snapped,
  };
}
