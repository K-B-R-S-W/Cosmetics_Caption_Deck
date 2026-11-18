"use client";

import { useEffect, useRef } from "react";

const READY_TITLE_PREFIX = "✓ Ready — ";
const READY_TITLE_DURATION_MS = 30_000;

export function useReadyTitle(signal: number, resetKey?: string | null) {
  const restoreRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!signal) return;
    const originalTitle = document.title;
    let active = true;
    let timeout = 0;

    const restore = () => {
      if (!active) return;
      active = false;
      window.clearTimeout(timeout);
      window.removeEventListener("pointerdown", restore, true);
      window.removeEventListener("keydown", restore, true);
      if (restoreRef.current === restore) restoreRef.current = null;
      if (document.title.startsWith(READY_TITLE_PREFIX)) {
        document.title = originalTitle;
      }
    };

    restoreRef.current = restore;
    document.title = `${READY_TITLE_PREFIX}${originalTitle}`;
    timeout = window.setTimeout(restore, READY_TITLE_DURATION_MS);
    window.addEventListener("pointerdown", restore, true);
    window.addEventListener("keydown", restore, true);

    return restore;
  }, [signal]);

  useEffect(() => () => {
    restoreRef.current?.();
  }, [resetKey]);
}
