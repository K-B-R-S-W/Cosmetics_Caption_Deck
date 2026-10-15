const SUPPORTED_VIDEO_TYPES = new Set([
  "video/mp4",
  "video/quicktime",
  "video/webm",
]);
const SUPPORTED_VIDEO_EXTENSION = /\.(mp4|mov|webm)$/i;

export const MAX_EDITOR_VIDEO_SECONDS = 4 * 60;

export function isSupportedEditorVideo(file: Pick<File, "name" | "type">) {
  return (
    SUPPORTED_VIDEO_TYPES.has(file.type.toLowerCase()) ||
    (file.type === "" && SUPPORTED_VIDEO_EXTENSION.test(file.name))
  );
}

export function isSupportedEditorDuration(duration: number) {
  return (
    Number.isFinite(duration) &&
    duration > 0 &&
    duration <= MAX_EDITOR_VIDEO_SECONDS
  );
}
