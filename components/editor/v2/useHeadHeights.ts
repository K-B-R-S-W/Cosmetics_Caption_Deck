"use client";

import { useEffect, useRef, useState } from "react";
import { headsWanted } from "@/lib/captions/design";
import { headTopsAt, titleYFor } from "@/lib/segmentation/personSegmenter";
import { useDesign, type DesignProps } from "./DesignPanels";

type Cue = Readonly<{ id: string; text: string; startMs: number; endMs: number }>;

/** Used where nobody is found at a caption, and no other caption gives a height. */
const USUAL_HEAD_Y = 0.12;

/** When a caption is measured: early on, when it is first read. */
const momentOf = (cue: Cue | undefined): number => cue ? cue.startMs + Math.min(cue.endMs - cue.startMs, 1200) / 2 : 0;

export type HeadProgress = Readonly<{ done: number; total: number }> | null;

/**
 * Measures, for each caption that goes behind the person, the height just above their head at
 * that moment, and saves it with the design so preview and export agree. Runs again only for
 * captions that are new (after splitting or adding) or moved in time, and never adds an undo step.
 */
export function useHeadHeights(props: DesignProps & Readonly<{ cues: readonly Cue[] }>): HeadProgress {
  const { design, settings } = useDesign(props);
  const latest = useRef({ design, settings, dispatch: props.dispatch });
  useEffect(() => { latest.current = { design, settings, dispatch: props.dispatch }; });
  const [progress, setProgress] = useState<HeadProgress>(null);
  const file = props.videoFile;
  const measured = (id: string) => design.headsVersion === 2 && design.heads?.[id] !== undefined;
  const cueById = new Map(props.cues.map((cue) => [cue.id, cue]));
  const shownAt = (id: string) => `${momentOf(cueById.get(id))}-${file?.size}`;
  const wanted = headsWanted(design, props.cues);
  // A height belongs to the moment it was measured at.
  const [seenAt, setSeenAt] = useState<ReadonlyMap<string, string>>(new Map());
  const unseen = file ? wanted.filter((id) => measured(id) && !seenAt.has(id)) : [];
  if (unseen.length) setSeenAt(new Map([...seenAt, ...unseen.map((id) => [id, shownAt(id)] as const)]));
  const missing = wanted.filter((id) => !measured(id) || (seenAt.has(id) && seenAt.get(id) !== shownAt(id)));
  const key = JSON.stringify(missing.map((id) => [id, momentOf(cueById.get(id)), shownAt(id)]));
  const cuesRef = useRef(props.cues);
  useEffect(() => { cuesRef.current = props.cues; });

  useEffect(() => {
    const list = JSON.parse(key) as [string, number, string][];
    if (!list.length || !file) return;
    const controller = new AbortController();
    const ids = list.map(([id]) => id);
    const times = list.map(([, ms]) => ms / 1000);
    const start = setTimeout(() => {
      setProgress({ done: 0, total: ids.length });
      headTopsAt(file, times, (done) => setProgress({ done, total: ids.length }), controller.signal, latest.current.design.presenter).then((tops) => {
        if (controller.signal.aborted) return;
        const found = tops.filter((top): top is number => top !== null).sort((a, b) => a - b);
        const usual = found.length ? found[Math.floor(found.length / 2)] : null;
        const { design: now, settings: nowSettings, dispatch } = latest.current;
        const present = new Set(cuesRef.current.map((cue) => cue.id));
        const heads: Record<string, number> = {};
        for (const [id, value] of Object.entries(now.headsVersion === 2 ? now.heads ?? {} : {})) if (present.has(id)) heads[id] = value;
        ids.forEach((id, index) => {
          const top = tops[index] ?? usual;
          heads[id] = top === null || top === undefined ? USUAL_HEAD_Y : titleYFor(top);
        });
        setSeenAt((old) => new Map([...old, ...list.map(([id, , at]) => [id, at] as const)]));
        dispatch({ type: "setProjectEffect", key: "smartStyle", quiet: true, value: { ...nowSettings, design: { ...now, heads, headsVersion: 2 } } as unknown as Record<string, unknown> });
      }).catch(() => { /* the usual height is used until the next try */ }).finally(() => { if (!controller.signal.aborted) setProgress(null); });
    }, 400);
    return () => { clearTimeout(start); controller.abort(); };
  }, [key, file]);
  return progress;
}
