export const EDITOR_PLAYBACK_RATES = [0.25, 0.5, 0.75, 1] as const;

export type EditorPlaybackRate = (typeof EDITOR_PLAYBACK_RATES)[number];

export function isEditorPlaybackRate(value: number): value is EditorPlaybackRate {
  return (EDITOR_PLAYBACK_RATES as readonly number[]).includes(value);
}

export function applyPlaybackRate(video: HTMLVideoElement, rate: number): void {
  const next = isEditorPlaybackRate(rate) ? rate : 1;
  video.playbackRate = next;
  const legacy = video as HTMLVideoElement & {
    webkitPreservesPitch?: boolean;
    mozPreservesPitch?: boolean;
  };
  video.preservesPitch = true;
  if ("webkitPreservesPitch" in legacy) legacy.webkitPreservesPitch = true;
  if ("mozPreservesPitch" in legacy) legacy.mozPreservesPitch = true;
}
