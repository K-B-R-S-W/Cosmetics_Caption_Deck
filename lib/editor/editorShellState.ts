export const MAX_EDITOR_VIDEO_SECONDS = 4 * 60;

export function isSupportedEditorDuration(duration: number) {
  return (
    Number.isFinite(duration) &&
    duration > 0 &&
    duration <= MAX_EDITOR_VIDEO_SECONDS
  );
}
