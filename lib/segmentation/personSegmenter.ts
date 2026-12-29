/**
 * Finds the person in a video frame, on this device. Nothing is uploaded. The library, its
 * WebAssembly and the model are only fetched when a project uses them.
 */
import type { PersonCutout } from "../renderer/frameEffects";

export type PersonFinder = (source: CanvasImageSource) => PersonCutout | null;

export const WASM_PATH = "/mediapipe";
export const MODEL_PATH = "/models/selfie_segmenter.tflite";

/** Turns the model's person probabilities into a soft-edged mask, and measures it. */
export function maskFromConfidence(values: Float32Array, width: number, height: number) {
  const alpha = new Uint8ClampedArray(width * height * 4);
  let total = 0;
  let headTop = 1;
  const rowNeeds = Math.max(2, Math.round(width * 0.04));
  for (let y = 0; y < height; y += 1) {
    let inRow = 0;
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      const v = Math.min(1, Math.max(0, (values[i] - 0.3) / 0.4));
      const soft = v * v * (3 - 2 * v);
      alpha[i * 4 + 3] = 255 * soft;
      total += soft;
      if (soft > 0.5) inRow += 1;
    }
    if (headTop === 1 && inRow >= rowNeeds) headTop = y / height;
  }
  return { alpha, coverage: total / (width * height), headTop };
}

/** Longest side of the frame the models are given. They work smaller inside, and reading back a full-size mask is slow. */
export const LONG_SIDE = 640;

/** The size to look at a frame in: its own shape, no longer than `LONG_SIDE`. Null before it has a picture. */
export function lookSize(source: CanvasImageSource): Readonly<{ width: number; height: number }> | null {
  const video = typeof HTMLVideoElement !== "undefined" && source instanceof HTMLVideoElement ? source : null;
  const width = video ? video.videoWidth : (source as HTMLCanvasElement).width;
  const height = video ? video.videoHeight : (source as HTMLCanvasElement).height;
  if (!width || !height) return null;
  const scale = Math.min(1, LONG_SIDE / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

let loading: Promise<PersonFinder> | null = null;

async function create(): Promise<PersonFinder> {
  const { FilesetResolver, ImageSegmenter } = await import("@mediapipe/tasks-vision");
  const files = await FilesetResolver.forVisionTasks(WASM_PATH);
  const options = (delegate: "GPU" | "CPU") => ({
    baseOptions: { modelAssetPath: MODEL_PATH, delegate },
    // Each frame on its own: seeking and exporting then give the same result for the same frame.
    runningMode: "IMAGE" as const,
    outputConfidenceMasks: true,
  });
  const segmenter = await ImageSegmenter.createFromOptions(files, options("GPU"))
    .catch(() => ImageSegmenter.createFromOptions(files, options("CPU")));
  const mask = document.createElement("canvas");
  const frame = document.createElement("canvas");
  let cached: { time: number; source: CanvasImageSource; value: PersonCutout | null } | null = null;
  return (source) => {
    // A paused preview redraws the same frame many times; the model runs once for it.
    const time = typeof HTMLVideoElement !== "undefined" && source instanceof HTMLVideoElement ? source.currentTime : null;
    if (time !== null && cached && cached.source === source && cached.time === time) return cached.value;
    // No picture decoded yet: ask again on the next frame.
    if (time !== null && (source as HTMLVideoElement).readyState < 2) return null;
    let value: PersonCutout | null = null;
    const size = lookSize(source);
    const frameContext = frame.getContext("2d");
    if (!size || !frameContext) return null;
    if (frame.width !== size.width || frame.height !== size.height) { frame.width = size.width; frame.height = size.height; }
    frameContext.drawImage(source, 0, 0, size.width, size.height);
    segmenter.segment(frame, (result) => {
      const confidence = result.confidenceMasks?.[0];
      if (!confidence) return;
      const { width, height } = confidence;
      const found = maskFromConfidence(confidence.getAsFloat32Array(), width, height);
      if (mask.width !== width || mask.height !== height) { mask.width = width; mask.height = height; }
      mask.getContext("2d")?.putImageData(new ImageData(found.alpha, width, height), 0, 0);
      value = { mask, coverage: found.coverage, headTop: found.headTop, pixels: found.alpha };
    });
    if (time !== null && value) cached = { time, source, value };
    return value;
  };
}

export function loadPersonFinder(): Promise<PersonFinder> {
  loading ??= create().catch((error: unknown) => { loading = null; throw error; });
  return loading;
}

/** Where a title behind the person should sit, so the head covers only the bottom of the letters. */
export const titleYFor = (headTop: number) => Math.min(0.45, Math.max(0.08, headTop - 0.015));

type HeadFinder = (source: CanvasImageSource) => number | null;

/** Measures the presenter's own head, not that of someone in a picture added above them. */
async function loadHeadFinder(point?: Readonly<{ x: number; y: number }>): Promise<HeadFinder> {
  const everyone = await loadPersonFinder();
  // Loaded here so the two files do not need each other at start. Without it, the highest head is used.
  const presenter = await import("./presenterFinder").then((module) => module.loadPresenterFinder()).catch(() => null);
  return (source) => {
    const found = everyone(source);
    if (!found || found.coverage < 0.08) return null;
    return (presenter?.(source, found, point) ?? found).headTop;
  };
}

/**
 * Where the top of the head is at each moment, using one video for all of them. Null where nobody
 * is found. `onProgress` is told how many are done.
 */
export async function headTopsAt(file: Blob, times: readonly number[], onProgress?: (done: number) => void, signal?: AbortSignal, point?: Readonly<{ x: number; y: number }>): Promise<(number | null)[]> {
  const finder = await loadHeadFinder(point);
  return lookAt(file, times, finder, onProgress, signal);
}

/** Shows one video at each moment in turn and collects what `look` finds there. */
export async function lookAt<T>(file: Blob, times: readonly number[], look: (video: HTMLVideoElement) => T, onProgress?: (done: number) => void, signal?: AbortSignal): Promise<T[]> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  const out: T[] = [];
  try {
    video.muted = true;
    video.preload = "auto";
    const ready = (event: "loadeddata" | "seeked") => new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("VIDEO_TIMEOUT")), 8_000);
      video.addEventListener(event, () => { clearTimeout(timer); resolve(); }, { once: true });
    });
    const loaded = ready("loadeddata");
    video.src = url;
    await loaded;
    for (const timeSec of times) {
      if (signal?.aborted) break;
      const seeked = ready("seeked");
      video.currentTime = Math.max(0.01, Math.min(timeSec, (video.duration || timeSec) - 0.05));
      await seeked;
      out.push(look(video));
      onProgress?.(out.length);
    }
    return out;
  } finally {
    video.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}

/** One moment of the video: the top of the presenter's head. Null when nobody is there. */
export async function headTopAt(file: Blob, timeSec: number, point?: Readonly<{ x: number; y: number }>): Promise<number | null> {
  return (await headTopsAt(file, [timeSec], undefined, undefined, point))[0] ?? null;
}
