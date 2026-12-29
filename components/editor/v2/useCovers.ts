"use client";

import { useEffect, useRef } from "react";
import { stepOf, type Cover } from "@/lib/captions/depth";
import { lookAt } from "@/lib/segmentation/personSegmenter";
import { loadCoverSearch, sameLook } from "@/lib/segmentation/presenterFinder";
import { useDesign, type DesignProps } from "./DesignPanels";

type Cue = Readonly<{ id: string; text: string; startMs: number; endMs: number }>;

/** Moments of a caption to look at: an added picture may only be there for part of it. */
const MOMENTS = [0.5, 0.2, 0.8] as const;

/**
 * For each caption behind everyone, looks once for the clothes of someone in an added picture, which
 * the person model misses, and saves where they are, so preview and export agree. No undo step.
 */
export function useCovers(props: DesignProps & Readonly<{ cues: readonly Cue[] }>): void {
  const { design, settings } = useDesign(props);
  const latest = useRef({ design, settings, dispatch: props.dispatch, cues: props.cues });
  useEffect(() => { latest.current = { design, settings, dispatch: props.dispatch, cues: props.cues }; });
  const key = props.cues.filter((cue) => cue.text.trim() && design.covers?.[cue.id] === undefined && stepOf(design, cue.id) === "behind").map((cue) => cue.id).join(",");
  const file = props.videoFile;
  const point = design.presenter;
  const presenterKey = point ? `${point.x},${point.y}` : "";

  useEffect(() => {
    if (!key || !file) return;
    const controller = new AbortController();
    const start = setTimeout(async () => {
      try {
        const ids = key.split(",");
        const byId = new Map(latest.current.cues.map((cue) => [cue.id, cue]));
        const times = ids.flatMap((id) => { const cue = byId.get(id)!; return MOMENTS.map((share) => (cue.startMs + (cue.endMs - cue.startMs) * share) / 1000); });
        const search = await loadCoverSearch(latest.current.design.presenter);
        const found = await lookAt(file, times, search, undefined, controller.signal);
        if (controller.signal.aborted) return;
        const { design: now, settings: nowSettings, dispatch } = latest.current;
        const covers: Record<string, readonly Cover[]> = { ...now.covers };
        ids.forEach((id, index) => {
          // One for each different picture the caption is shown over.
          covers[id] ??= found.slice(index * MOMENTS.length, (index + 1) * MOMENTS.length)
            .reduce<Cover[]>((list, item) => item && !list.some((other) => sameLook(other, item)) ? [...list, item] : list, []);
        });
        dispatch({ type: "setProjectEffect", key: "smartStyle", quiet: true, value: { ...nowSettings, design: { ...now, covers } } as unknown as Record<string, unknown> });
      } catch { /* People are still found; clothes are looked for again next time. */ }
    }, 500);
    return () => { clearTimeout(start); controller.abort(); };
  }, [key, file, presenterKey]);
}
