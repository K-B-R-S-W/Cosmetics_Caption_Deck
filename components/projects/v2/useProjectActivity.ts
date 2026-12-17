"use client";
import { useEffect, useState } from "react";
import { parseActivityResponse, type ProjectActivityMap } from "@/lib/projects/projectActivity";

const POLL_MS = 10_000;

/** null until the first successful load, or if the endpoint is unavailable. */
export function useProjectActivity(refreshKey: unknown): ProjectActivityMap | null {
  const [activity, setActivity] = useState<ProjectActivityMap | null>(null);
  const [tick, setTick] = useState(0);
  const generating = activity !== null && Object.values(activity).includes("generating");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/projects/activity", { cache: "no-store", signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => {
        const next = parseActivityResponse(body);
        if (next && !controller.signal.aborted) setActivity(next);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [refreshKey, tick]);
  useEffect(() => {
    if (!generating) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") setTick((value) => value + 1);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [generating]);
  return activity;
}
