"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { pollAlignmentStatus } from "./client";
import type { AlignmentState, AlignedWordResult } from "./status";

export function useAlignmentPolling(
  onCompleted: (words: readonly AlignedWordResult[]) => void,
  options: Readonly<{
    resetKey?: string | null;
    poll?: typeof pollAlignmentStatus;
  }> = {},
) {
  const poll = options.poll ?? pollAlignmentStatus;
  const [state, setState] = useState<AlignmentState | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [trackedKey, setTrackedKey] = useState<string | null>(options.resetKey ?? null);
  const abortRef = useRef<AbortController | null>(null);
  const appliedJobRef = useRef<string | null>(null);

  if (trackedKey !== (options.resetKey ?? null)) {
    setTrackedKey(options.resetKey ?? null);
    setState(null);
    setDismissed(false);
  }

  const dismiss = useCallback(() => setDismissed(true), []);
  const abortPolling = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  const start = useCallback((jobId: string) => {
    abortPolling();
    const controller = new AbortController();
    abortRef.current = controller;
    setDismissed(false);
    setState(null);
    void poll(jobId, {
      signal: controller.signal,
      onStatus: (status) => {
        if (controller.signal.aborted) return;
        setState(status.state);
        if (
          status.state === "completed" &&
          status.words &&
          status.words.length > 0 &&
          appliedJobRef.current !== jobId
        ) {
          appliedJobRef.current = jobId;
          onCompleted(status.words);
        }
      },
    });
  }, [abortPolling, onCompleted, poll]);

  useEffect(() => () => {
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  useEffect(() => {
    abortPolling();
  }, [abortPolling, options.resetKey]);

  return { state, dismissed, start, dismiss, abortPolling };
}
