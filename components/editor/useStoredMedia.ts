"use client";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import {
  canStore,
  downloadVideo,
  fetchMediaState,
  sameAsStored,
  uploadThumbnail,
  uploadVideo,
  type RemoteMedia,
} from "@/lib/projects/projectMediaClient";

export type StoredMediaStatus =
  | { phase: "idle" }
  | { phase: "restoring" | "saving"; progress: number }
  | { phase: "saved" }
  | { phase: "error"; message: string; retry: () => void };

type Args = {
  projectId: string | undefined;
  videoFile: File | null;
  /** The reconnect state: "unavailable" means nothing is attached and no local handle was found. */
  sourcePhase: string;
  pick: (file: File) => void;
  enabled: boolean;
  /** Use the stored copy when a remembered local file only needs permission (the new editor). */
  useStoredWhenPermissionNeeded?: boolean;
};

const RESTORE_SETTLE_MS = 1500;
/** Waits before asking again. Looking up what is stored matters most: without it nothing is brought back or saved. */
const LOOKUP_WAITS_MS = [1000, 3000, 10_000, 30_000, 60_000];
const RESTORE_WAITS_MS = [1000, 5000];
const UPLOAD_WAITS_MS = [2000, 10_000, 30_000];

/** Tries again after each wait while `wanted`, then gives up with the last error. */
async function persist<T>(work: () => Promise<T>, waits: readonly number[], wanted: () => boolean): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try { return await work(); } catch (error) {
      if (attempt >= waits.length || !wanted()) throw error;
      await new Promise((resolve) => setTimeout(resolve, waits[attempt]));
      if (!wanted()) throw error;
    }
  }
}

/**
 * Nothing is attached. With `useStoredWhenPermissionNeeded`, "permission-needed" counts too: this
 * browser remembers a local file it cannot read until the person clicks, but the stored copy needs
 * no click. The new editor has no reconnect bar to click, so it uses the stored copy. The same goes
 * for "error": the remembered file was moved, deleted or cannot be read.
 */
const nothingAttached = (phase: string, orPermission: boolean) =>
  phase === "unavailable" || (orPermission && (phase === "permission-needed" || phase === "error"));

/**
 * Keeps a project's source video in the bucket. On a device with no local copy it downloads the
 * stored one and attaches it like a picked file; once a local video is attached it uploads it.
 */
export function useStoredMedia({ projectId, videoFile, sourcePhase, pick, enabled, useStoredWhenPermissionNeeded = false }: Args) {
  const [remote, setRemote] = useState<(RemoteMedia & { projectId: string }) | null>(null);
  const [reload, bumpReload] = useReducer((n: number) => n + 1, 0);
  const [status, setStatus] = useState<StoredMediaStatus>({ phase: "idle" });
  const [gaveUp, setGaveUp] = useState<string | null>(null);
  // The project whose stored video was already brought back; it is not downloaded twice.
  const [restoredFor, setRestoredFor] = useState<string | null>(null);
  const restored = useRef(new Set<string>());
  const uploaded = useRef(new WeakSet<File>());
  const fromStorage = useRef(new WeakSet<File>());
  const thumbSent = useRef(new Set<string>());
  const needThumb = useRef(new Set<string>());
  const latest = useRef({ projectId, videoFile, sourcePhase, pick });
  useEffect(() => {
    latest.current = { projectId, videoFile, sourcePhase, pick };
  });

  useEffect(() => {
    if (!enabled || !projectId) return;
    const controller = new AbortController();
    persist(() => fetchMediaState(projectId, controller.signal), LOOKUP_WAITS_MS, () => !controller.signal.aborted)
      .then((state) => !controller.signal.aborted && setRemote({ ...state, projectId }))
      .catch(() => {
        if (controller.signal.aborted) return;
        setStatus({ phase: "error", message: "Couldn't check for your saved video.", retry: () => { setStatus({ phase: "idle" }); bumpReload(); } });
      });
    return () => controller.abort();
  }, [enabled, projectId, reload]);

  // Back online: whatever gave up starts again by itself.
  const failed = useRef<(() => void) | null>(null);
  useEffect(() => { failed.current = status.phase === "error" ? status.retry : null; });
  useEffect(() => {
    const again = () => failed.current?.();
    window.addEventListener("online", again);
    return () => window.removeEventListener("online", again);
  }, []);

  const current = remote && remote.projectId === projectId && remote.enabled ? remote : null;
  const stored = current?.media ?? null;

  // A new device: nothing attached and no local handle, so use the stored copy.
  useEffect(() => {
    if (!projectId || !stored || videoFile || !nothingAttached(sourcePhase, useStoredWhenPermissionNeeded) || restored.current.has(projectId)) return;
    const controller = new AbortController();
    const done = restored.current;
    let started = false;
    let finished = false;
    // Wait for the local reconnect check to finish; a local copy wins when there is one.
    const timer = setTimeout(() => {
      if (latest.current.videoFile || !nothingAttached(latest.current.sourcePhase, useStoredWhenPermissionNeeded)) return;
      started = true;
      done.add(projectId);
      setStatus({ phase: "restoring", progress: 0 });
      let first = true;
      persist(async () => {
        // A link only works for a while, so another try gets a fresh one.
        const from = first ? stored : (await fetchMediaState(projectId, controller.signal)).media ?? stored;
        first = false;
        return downloadVideo(from, (progress) => setStatus({ phase: "restoring", progress }), controller.signal);
      }, RESTORE_WAITS_MS, () => !controller.signal.aborted && !latest.current.videoFile)
        .then((file) => {
          finished = true;
          setRestoredFor(projectId);
          if (controller.signal.aborted || latest.current.videoFile) return setStatus({ phase: "idle" });
          fromStorage.current.add(file);
          setStatus({ phase: "idle" });
          latest.current.pick(file);
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          finished = true;
          setGaveUp(projectId);
          setStatus({
            phase: "error", message: "Couldn't load the saved video. Try again, or choose the video file.",
            retry: () => { done.delete(projectId); setGaveUp(null); setStatus({ phase: "idle" }); bumpReload(); },
          });
        });
    }, RESTORE_SETTLE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
      // Stopped part way (the effect re-ran, or a hot reload): allow a fresh start instead of
      // leaving "Loading your saved video" on screen with no download behind it.
      if (started && !finished) {
        done.delete(projectId);
        setStatus((now) => (now.phase === "restoring" ? { phase: "idle" } : now));
      }
    };
  }, [projectId, stored, videoFile, sourcePhase, useStoredWhenPermissionNeeded]);

  // A local video is attached: keep a copy in the bucket.
  useEffect(() => {
    if (!projectId || !current || !videoFile || sourcePhase !== "attached") return;
    if (fromStorage.current.has(videoFile) || uploaded.current.has(videoFile)) return;
    if (sameAsStored(stored, videoFile) || !canStore(videoFile)) return;
    uploaded.current.add(videoFile);
    queueMicrotask(() => setStatus({ phase: "saving", progress: 0 }));
    const sent = uploaded.current;
    const still = () => latest.current.projectId === projectId && latest.current.videoFile === videoFile;
    persist(() => uploadVideo(projectId, videoFile, (progress) => still() && setStatus({ phase: "saving", progress })), UPLOAD_WAITS_MS, still)
      .then(() => {
        if (latest.current.projectId !== projectId) return;
        setStatus({ phase: "saved" });
        thumbSent.current.delete(projectId);
        needThumb.current.add(projectId);
        bumpReload();
      })
      .catch(() => {
        // Another video was chosen meanwhile; that one is being saved.
        if (!still()) return;
        setStatus({
          phase: "error", message: "Couldn't save the video online. It is still on your device.",
          retry: () => { sent.delete(videoFile); setStatus({ phase: "idle" }); bumpReload(); },
        });
      });
  }, [projectId, current, stored, videoFile, sourcePhase]);

  // Leaving now would lose the online copy, and with it the video on the next visit.
  const saving = status.phase === "saving";
  useEffect(() => {
    if (!saving) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saving]);

  const sendThumbnail = useCallback(
    (image: Blob) => {
      if (!projectId || !current || thumbSent.current.has(projectId)) return;
      // One per session: only when none is stored yet, or a new video was just saved.
      if (current.thumbnailUrl && !needThumb.current.has(projectId)) return;
      thumbSent.current.add(projectId);
      void uploadThumbnail(projectId, image).then(() => needThumb.current.delete(projectId)).catch(() => thumbSent.current.delete(projectId));
    },
    [projectId, current],
  );

  const dismiss = useCallback(() => setStatus({ phase: "idle" }), []);
  /**
   * A stored video is on its way back: nothing is attached yet, the download has not failed, and
   * it has not already been brought back (if that video is later detached, the editor offers to
   * choose a video instead of waiting for a download that will not start).
   */
  const expecting = Boolean(
    useStoredWhenPermissionNeeded && projectId && stored && !videoFile && (nothingAttached(sourcePhase, true) || sourcePhase === "checking")
      && gaveUp !== projectId && (restoredFor !== projectId || status.phase === "restoring"),
  );
  return { status, dismiss, expecting, sendThumbnail: current ? sendThumbnail : undefined };
}
