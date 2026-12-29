"use client";

import { useEffect, useRef } from "react";
import { MAX_COVERS, stepOf, type Cover } from "@/lib/captions/depth";
import { lookAt } from "@/lib/segmentation/personSegmenter";
import { loadCoverSearch, sameLook } from "@/lib/segmentation/presenterFinder";
import { useDesign, type DesignProps } from "./DesignPanels";

type Cue = Readonly<{ id: string; text: string; startMs: number; endMs: number }>;

/** Moments of a caption to look at: an added picture may only be there for part of it. */
const MOMENTS = [0.5, 0.2, 0.8] as const;
/** Seconds before and after it, when a picture card shown with the caption is not there. */
const AROUND = [-4, -1.5, 1.5, 4] as const;
const EACH = AROUND.length + MOMENTS.length;

/**
 * For each caption that was sent back, looks once for what the person model misses (clothes of someone
 * in an added picture, picture cards, parts of the presenter), and saves where they are, so preview and export agree. No undo step.
 */
export function useCovers(props: DesignProps & Readonly<{ cues: readonly Cue[] }>): void {
  const { design, settings } = useDesign(props);
  const latest = useRef({ design, settings, dispatch: props.dispatch, cues: props.cues });
  useEffect(() => { latest.current = { design, settings, dispatch: props.dispatch, cues: props.cues }; });
  const key = props.cues.filter((cue) => cue.text.trim() && design.covers?.[cue.id] === undefined && stepOf(design, cue.id) !== "front").map((cue) => cue.id).join(",");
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
        const times = ids.flatMap((id) => { const cue = byId.get(id)!; return [
          ...AROUND.map((by) => (by < 0 ? cue.startMs : cue.endMs) / 1000 + by),
          ...MOMENTS.map((share) => (cue.startMs + (cue.endMs - cue.startMs) * share) / 1000),
        ]; });
        const search = await loadCoverSearch(latest.current.design.presenter);
        let turn = 0;
        let before: ReturnType<typeof search.glance>[] = [];
        const found = await lookAt(file, times, (video): Cover[] => {
          const at = turn++ % EACH;
          if (at === 0) before = [];
          if (at >= AROUND.length) return search.find(video, before);
          before.push(search.glance(video));
          return [];
        }, undefined, controller.signal);
        if (controller.signal.aborted) return;
        const { design: now, settings: nowSettings, dispatch } = latest.current;
        const covers: Record<string, readonly Cover[]> = { ...now.covers };
        ids.forEach((id, index) => {
          // One for each different picture the caption is shown over.
          covers[id] ??= found.slice(index * EACH, (index + 1) * EACH).flat()
            .reduce<Cover[]>((list, item) => list.some((other) => sameLook(other, item)) ? list : [...list, item], []).slice(0, MAX_COVERS);
        });
        dispatch({ type: "setProjectEffect", key: "smartStyle", quiet: true, value: { ...nowSettings, design: { ...now, covers } } as unknown as Record<string, unknown> });
      } catch { /* People are still found; clothes are looked for again next time. */ }
    }, 500);
    return () => { clearTimeout(start); controller.abort(); };
  }, [key, file, presenterKey]);
}
