// This must match both transcription_reservation_config.audio_byte_ceiling and
// storage.buckets.file_size_limit in the Step 6 reservation migration.
export const MAX_TRANSCRIPTION_AUDIO_BYTES = 16_777_216;
export const MAX_SOURCE_VIDEO_BYTES = 150_000_000;
export const MAX_TRANSCRIPTION_SECONDS = 240;
export const DURATION_TOLERANCE_SECONDS = 0.25;
export const SOURCE_VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"] as const;
export type SourceDeclaration = { sourceBytes: number; sourceType: string; durationSeconds: number };
export type MediaLimitCode = "VIDEO_TOO_LARGE" | "VIDEO_TOO_LONG" | "VIDEO_TYPE_INVALID" | "MEDIA_MISMATCH";
export const MEDIA_LIMIT_MESSAGES: Record<MediaLimitCode, string> = {
  VIDEO_TOO_LARGE: "Choose a video no larger than 150 MB.",
  VIDEO_TOO_LONG: "Choose a video no longer than 4 minutes.",
  VIDEO_TYPE_INVALID: "Choose an MP4, MOV or WebM video.",
  MEDIA_MISMATCH: "The uploaded audio does not match the video details. Please try again.",
};
export function sourceLimitCode(value: Partial<SourceDeclaration>): MediaLimitCode | null {
  if (!SOURCE_VIDEO_TYPES.includes(value.sourceType as typeof SOURCE_VIDEO_TYPES[number])) return "VIDEO_TYPE_INVALID";
  if (!Number.isSafeInteger(value.sourceBytes) || (value.sourceBytes ?? 0) <= 0) return "MEDIA_MISMATCH";
  if (value.sourceBytes! > MAX_SOURCE_VIDEO_BYTES) return "VIDEO_TOO_LARGE";
  if (!Number.isFinite(value.durationSeconds) || (value.durationSeconds ?? 0) <= 0) return "MEDIA_MISMATCH";
  return value.durationSeconds! > MAX_TRANSCRIPTION_SECONDS + DURATION_TOLERANCE_SECONDS ? "VIDEO_TOO_LONG" : null;
}
