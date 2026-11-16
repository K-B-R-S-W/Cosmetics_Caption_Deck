// @vitest-environment jsdom

import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { AlignmentStatus } from "./status";
import type { pollAlignmentStatus } from "./client";

type PollOptions = NonNullable<Parameters<typeof pollAlignmentStatus>[1]>;
function fakePoll(run: (jobId: string, options: PollOptions) => Promise<AlignmentStatus | null>) {
  return vi.fn(run) as unknown as typeof pollAlignmentStatus;
}
import { useAlignmentPolling } from "./useAlignmentPolling";

const words = [{ id: "c1w1", start: 0.1, end: 0.2 }];

describe("useAlignmentPolling", () => {
  it("applies a completed result exactly once per job", async () => {
    const onCompleted = vi.fn();
    const poll = fakePoll(async (_jobId, options) => {
      options.onStatus?.({ state: "completed", words });
      options.onStatus?.({ state: "completed", words });
      return { state: "completed", words } as AlignmentStatus;
    });
    const { result } = renderHook(() => useAlignmentPolling(onCompleted, { poll }));
    act(() => result.current.start("job-1"));
    await waitFor(() => expect(result.current.state).toBe("completed"));
    expect(onCompleted).toHaveBeenCalledTimes(1);
    expect(onCompleted).toHaveBeenCalledWith(words);
  });

  it("aborts polling on unmount", () => {
    let captured: AbortSignal | undefined;
    const poll = fakePoll((_jobId, options) => {
      captured = options.signal;
      return new Promise<never>(() => undefined);
    });
    const { result, unmount } = renderHook(() => useAlignmentPolling(vi.fn(), { poll }));
    act(() => result.current.start("job-1"));
    expect(captured?.aborted).toBe(false);
    unmount();
    expect(captured?.aborted).toBe(true);
  });

  it("keeps failure state and lets the user dismiss the note", async () => {
    const poll = fakePoll(async (_jobId, options) => {
      options.onStatus?.({ state: "failed" });
      return { state: "failed" } as AlignmentStatus;
    });
    const { result } = renderHook(() => useAlignmentPolling(vi.fn(), { poll }));
    act(() => result.current.start("job-1"));
    await waitFor(() => expect(result.current.state).toBe("failed"));
    expect(result.current.dismissed).toBe(false);
    act(() => result.current.dismiss());
    expect(result.current.dismissed).toBe(true);
  });

  it("aborts the previous poll when a new job starts", () => {
    const signals: AbortSignal[] = [];
    const poll = fakePoll((_jobId, options) => {
      if (options.signal) signals.push(options.signal);
      return new Promise<never>(() => undefined);
    });
    const { result } = renderHook(() => useAlignmentPolling(vi.fn(), { poll }));
    act(() => result.current.start("job-1"));
    act(() => result.current.start("job-2"));
    expect(signals).toHaveLength(2);
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);
  });
});
