"use client";

import { useEffect, useRef, useState } from "react";
import { MAX_COVERS, lookedAt, stepOf, type Cover } from "@/lib/captions/depth";
import { lookAt } from "@/lib/segmentation/personSegmenter";
import { loadCoverSearch, sameLook } from "@/lib/segmentation/presenterFinder";
import { useDesign, type DesignProps } from "./DesignPanels";

type Cue = Readonly<{ id: string; text: string; startMs: number; endMs: number }>;

/** Moments of a caption to look at: an added picture may only be there for part of it. */
const MOMENTS = [0.5, 0.2, 0.8] as const;
/** Seconds before and after it, when a picture card shown with the caption is not there. */
const AROUND = [-4, -1.5, 1.5, 4] as const;
const EACH = AROUND.length + MOMENTS.length;
/** Captions looked at before saving: enough to load the video once for several, few enough that little is lost when interrupted. */
const BATCH = 4;

const NONE: ReadonlySet<string> = new Set();

/**
 * For each caption that was sent back, looks once for what the person model misses (clothes of someone
 * in an added picture, picture cards, parts of the presenter), and saves where they are, so preview and
 * export agree. Looks again when a caption is moved in time. No undo step.
 * Returns how many are still to do, so an export can wait for them.
 */
export function useCovers(props: DesignProps & Readonly<{ cues: readonly Cue[] }>): number {
  const { design, settings } = useDesign(props);
  const latest = useRef({ design, settings, dispatch: props.dispatch, cues: props.cues });
  useEffect(() => { latest.current = { design, settings, dispatch: props.dispatch, cues: props.cues }; });
  const file = props.videoFile;
  const back = props.cues.filter((cue) => cue.text.trim() && stepOf(design, cue.id) !== "front");
  const shownAt = (cue: Cue) => `${cue.startMs}-${cue.endMs}-${file?.size}`;
  // What was found belongs to the moment it was found at.
  const [seenAt, setSeenAt] = useState<ReadonlyMap<string, string>>(new Map());
  const unseen = file ? back.filter((cue) => lookedAt(design, cue.id) && !seenAt.has(cue.id)) : [];
  if (unseen.length) setSeenAt(new Map([...seenAt, ...unseen.map((cue) => [cue.id, shownAt(cue)] as const)]));
  // Tried without success for this video: not tried again, so it cannot hold up the others or an export.
  const [failed, setFailed] = useState<ReadonlySet<string>>(NONE);
  const wanted = file ? back.filter((cue) => !failed.has(`${cue.id}@${shownAt(cue)}`)
    && (!lookedAt(design, cue.id) || (seenAt.has(cue.id) && seenAt.get(cue.id) !== shownAt(cue)))) : [];
  // Only the next few: sending another caption back does not start these again.
  const key = JSON.stringify(wanted.slice(0, BATCH).map((cue) => [cue.id, cue.startMs, cue.endMs, shownAt(cue)]));
  const point = design.presenter;
  const presenterKey = point ? `${point.x},${point.y}` : "";

  useEffect(() => {
    const batch = JSON.parse(key) as [string, number, number, string][];
    if (!batch.length || !file) return;
    const controller = new AbortController();
    const start = setTimeout(async () => {
      try {
        const times = batch.flatMap(([, startMs, endMs]) => [
          ...AROUND.map((by) => (by < 0 ? startMs : endMs) / 1000 + by),
          ...MOMENTS.map((share) => (startMs + (endMs - startMs) * share) / 1000),
        ]);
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
        batch.forEach(([id], index) => {
          // One for each different picture the caption is shown over. What the user pointed at stays.
          const pointedAt = (covers[id] ?? []).filter((cover) => cover.hand).map(({ early: _early, ...cover }) => cover);
          covers[id] = found.slice(index * EACH, (index + 1) * EACH).flat()
            .reduce<Cover[]>((list, item) => list.some((other) => sameLook(other, item)) ? list : [...list, item], pointedAt).slice(0, MAX_COVERS);
        });
        setSeenAt((old) => new Map([...old, ...batch.map(([id, , , at]) => [id, at] as const)]));
        dispatch({ type: "setProjectEffect", key: "smartStyle", quiet: true, value: { ...nowSettings, design: { ...now, covers } } as unknown as Record<string, unknown> });
      } catch {
        // People are still found without this.
        if (!controller.signal.aborted) setFailed((old) => new Set([...old, ...batch.map(([id, , , at]) => `${id}@${at}`)]));
      }
    }, 500);
    return () => { clearTimeout(start); controller.abort(); };
  }, [key, file, presenterKey]);
  return wanted.length;
}
