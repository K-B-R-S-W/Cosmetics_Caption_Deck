"use client";
import { useEffect, type RefObject } from "react";
import { captureFrame, writeThumbnail } from "@/lib/projects/projectThumbnails";

/**
 * Saves a poster frame for the projects page while a project's video is open.
 * Listens in the capture phase on the document because media events do not
 * bubble and the <video> element can be replaced when the source changes.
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
      void captureFrame(video).then((image) => {
        if (image && !disposed) {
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
