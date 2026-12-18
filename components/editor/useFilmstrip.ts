"use client";

import { useEffect, useState } from "react";
import { closeFilmstrip, extractFilmstrip, type Filmstrip } from "@/lib/media/filmstrip";

/** Video pictures for the timeline. Failing quietly is fine: the timeline works without them. */
export function useFilmstrip(file: File | null, durationMs: number | null, key: string | null): Filmstrip | null {
  const [loaded, setLoaded] = useState<{ key: string; strip: Filmstrip } | null>(null);

  useEffect(() => {
    if (!file || !key || !durationMs || durationMs <= 0) return;
    const controller = new AbortController();
    let mine: Filmstrip | null = null;
    // Wait a moment so the player and waveform get the first go at the file.
    const timer = setTimeout(() => {
      extractFilmstrip(file, durationMs, { signal: controller.signal }).then((strip) => {
        if (controller.signal.aborted) { closeFilmstrip(strip); return; }
        mine = strip;
        setLoaded((previous) => { closeFilmstrip(previous?.strip ?? null); return { key, strip }; });
      }).catch(() => undefined);
    }, 400);
    return () => {
      clearTimeout(timer);
      controller.abort();
      if (mine) closeFilmstrip(mine);
    };
  }, [durationMs, file, key]);

  return loaded && loaded.key === key && file ? loaded.strip : null;
}
