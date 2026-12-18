export type Filmstrip = Readonly<{
  durationMs: number;
  /** One picture per equal slice of the video, in order. */
  frames: readonly ImageBitmap[];
  /** Width over height of one picture. */
  aspect: number;
}>;

export const FILMSTRIP_FRAME_COUNT = 40;
export const FILMSTRIP_FRAME_HEIGHT = 88;

/** Picks the middle of each slice, so the first picture is not always a black first frame. */
export function filmstripTimes(durationMs: number, count: number): number[] {
  if (!Number.isFinite(durationMs) || durationMs <= 0 || count < 1) return [];
  return Array.from({ length: count }, (_, index) => ((index + 0.5) / count) * durationMs);
}

/** Which pictures cover the visible part of the strip, with one spare on each side. */
export function visibleFrameRange(
  frameCount: number,
  durationMs: number,
  scrollLeftPx: number,
  viewportWidthPx: number,
  pixelsPerMs: number,
): { start: number; end: number } {
  if (frameCount < 1 || durationMs <= 0 || pixelsPerMs <= 0) return { start: 0, end: 0 };
  const startMs = Math.max(0, scrollLeftPx / pixelsPerMs);
  const endMs = Math.min(durationMs, (scrollLeftPx + viewportWidthPx) / pixelsPerMs);
  return {
    start: Math.max(0, Math.floor((startMs / durationMs) * frameCount) - 1),
    end: Math.min(frameCount, Math.ceil((endMs / durationMs) * frameCount) + 1),
  };
}

function seek(video: HTMLVideoElement, timeSeconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = () => { cleanup(); resolve(); };
    const fail = () => { cleanup(); reject(new Error("Could not read a frame")); };
    const stop = () => { cleanup(); reject(new DOMException("Cancelled", "AbortError")); };
    const cleanup = () => {
      video.removeEventListener("seeked", done);
      video.removeEventListener("error", fail);
      signal.removeEventListener("abort", stop);
    };
    video.addEventListener("seeked", done);
    video.addEventListener("error", fail);
    signal.addEventListener("abort", stop);
    video.currentTime = timeSeconds;
  });
}

/**
 * Reads a row of small pictures out of the video with a hidden player, so it works for any video
 * the browser can play. It never touches the editor's own player, so playback is not disturbed.
 */
export async function extractFilmstrip(
  file: Blob,
  durationMs: number,
  options: { signal: AbortSignal; count?: number; height?: number },
): Promise<Filmstrip> {
  const count = options.count ?? FILMSTRIP_FRAME_COUNT;
  const height = options.height ?? FILMSTRIP_FRAME_HEIGHT;
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.preload = "auto";
  video.playsInline = true;
  const frames: ImageBitmap[] = [];
  try {
    video.src = url;
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error("Could not open the video"));
      options.signal.addEventListener("abort", () => reject(new DOMException("Cancelled", "AbortError")), { once: true });
    });
    const aspect = video.videoWidth > 0 && video.videoHeight > 0 ? video.videoWidth / video.videoHeight : 9 / 16;
    const width = Math.max(1, Math.round(height * aspect));
    for (const timeMs of filmstripTimes(durationMs, count)) {
      await seek(video, Math.min(timeMs, durationMs - 1) / 1000, options.signal);
      frames.push(await createImageBitmap(video, { resizeWidth: width, resizeHeight: height, resizeQuality: "medium" }));
    }
    return { durationMs, frames, aspect };
  } catch (error) {
    for (const frame of frames) frame.close();
    throw error;
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

export function closeFilmstrip(strip: Filmstrip | null) {
  if (strip) for (const frame of strip.frames) frame.close();
}
