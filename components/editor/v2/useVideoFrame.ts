"use client";

import { useCallback, useEffect, useState } from "react";
import { readThumbnail } from "@/lib/projects/projectThumbnails";

/**
 * A frame of the user's video for the style previews: the one this browser kept, then each
 * new one the editor captures (on load, seek and pause). Null until there is one.
 */
export function useVideoFrame(accountId: string | undefined, projectId: string | undefined) {
  const [frame, setFrame] = useState<HTMLImageElement | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);

  useEffect(() => {
    if (!accountId || !projectId) return;
    let cancelled = false;
    void readThumbnail(accountId, projectId)
      .then((stored) => { if (!cancelled && stored) setBlob((current) => current ?? stored); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [accountId, projectId]);

  useEffect(() => {
    if (!blob) return;
    let cancelled = false;
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => { if (!cancelled) setFrame(image); };
    image.src = url;
    return () => {
      cancelled = true;
      URL.revokeObjectURL(url);
    };
  }, [blob]);

  /** Give it each newly captured frame. */
  const onCapture = useCallback((image: Blob) => setBlob(image), []);
  return { frame, onCapture };
}
