"use client";
import { useEffect, type RefObject } from "react";
import { captureFrame, readThumbnail, writeThumbnail } from "@/lib/projects/projectThumbnails";

/**
 * Saves a poster frame for the projects page while a project's video is open.
 * Listens in the capture phase on the document because media events do not
 * bubble and the <video> element can be replaced when the source changes.
 * The end of the video (a closing card) and nearly black frames are left out, unless there is
 * nothing to show yet.
 */
export function useThumbnailCapture(
  videoRef: RefObject<HTMLVideoElement | null>,
  accountId: string | undefined,
  projectId: string | undefined,
  enabled: boolean,
  /** Also keeps a copy with the stored video, when there is one. */
  onCapture?: (image: Blob) => void,
) {
  useEffect(() => {
    if (!enabled || !accountId || !projectId) return;
    let disposed = false;
    const onFrame = (event: Event) => {
      const video = videoRef.current;
      if (!video || event.target !== video) return;
      const atEnd = video.ended || (video.duration > 1 && video.currentTime > video.duration - 0.5);
      void captureFrame(video).then(async (frame) => {
        if (!frame || disposed) return;
        const { image, dark } = frame;
        if ((atEnd || dark) && await readThumbnail(accountId, projectId)) return;
        if (!disposed) {
          void writeThumbnail(accountId, projectId, image);
          onCapture?.(image);
        }
      });
    };
    const events = ["loadeddata", "seeked", "pause"];
    for (const name of events) document.addEventListener(name, onFrame, true);
    return () => {
      disposed = true;
      for (const name of events) document.removeEventListener(name, onFrame, true);
    };
  }, [videoRef, accountId, projectId, enabled, onCapture]);
}
