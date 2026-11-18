"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { pollAlignmentStatus } from "@/lib/aligner/client";
import type {
  AlignedWordResult,
  AlignmentState,
} from "@/lib/aligner/status";
import { useAlignmentPolling } from "@/lib/aligner/useAlignmentPolling";

const TERMINAL_STATES: readonly AlignmentState[] = [
  "completed",
  "failed",
  "expired",
  "cancelled",
];

export function isAlignmentInProgress(
  state: AlignmentState | null,
  pollEnded: boolean,
): boolean {
  return !pollEnded && (state === "queued" || state === "aligning");
}

type PollEnd = Readonly<{
  resetKey: string | null;
  run: number;
}>;

export function useAlignmentProgress(
  onCompleted: (words: readonly AlignedWordResult[]) => void,
  options: Readonly<{
    resetKey?: string | null;
    poll?: typeof pollAlignmentStatus;
  }> = {},
) {
  const basePoll = options.poll ?? pollAlignmentStatus;
  const resetKey = options.resetKey ?? null;
  const [pollEnd, setPollEnd] = useState<PollEnd | null>(null);
  const [runId, setRunId] = useState(0);
  const [completionSignal, setCompletionSignal] = useState(0);
  const runRef = useRef(0);
  const mountedRef = useRef(true);
  const previousStateRef = useRef<AlignmentState | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const trackedPoll = useCallback<typeof pollAlignmentStatus>(async (
    jobId,
    pollOptions,
  ) => {
    const run = runRef.current;
    const status = await basePoll(jobId, pollOptions);
    if (
      mountedRef.current &&
      runRef.current === run &&
      (!status || !TERMINAL_STATES.includes(status.state))
    ) {
      // pollAlignmentStatus resolves on timeout, fetch exhaustion, or abort.
      // The hook itself keeps the last onStatus value, so release the export
      // gate here instead of leaving "aligning" stuck forever.
      setPollEnd({ resetKey, run });
    }
    return status;
  }, [basePoll, resetKey]);

  const {
    start: startPolling,
    state,
    dismissed,
    dismiss,
    abortPolling,
  } = useAlignmentPolling(onCompleted, {
    resetKey: options.resetKey,
    poll: trackedPoll,
  });

  useEffect(() => {
    const previous = previousStateRef.current;
    previousStateRef.current = state;
    if (
      state === "completed" &&
      (previous === "queued" || previous === "aligning")
    ) {
      setCompletionSignal((value) => value + 1);
    }
  }, [state]);

  const start = useCallback((jobId: string) => {
    const nextRun = runRef.current + 1;
    runRef.current = nextRun;
    setRunId(nextRun);
    startPolling(jobId);
  }, [startPolling]);

  const pollEnded = Boolean(
    pollEnd &&
    pollEnd.run === runId &&
    pollEnd.resetKey === resetKey,
  );

  return {
    state,
    dismissed,
    start,
    dismiss,
    abortPolling,
    completionSignal,
    inProgress: isAlignmentInProgress(state, pollEnded),
  };
}
