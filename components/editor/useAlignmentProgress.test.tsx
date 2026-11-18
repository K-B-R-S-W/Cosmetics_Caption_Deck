// @vitest-environment jsdom

import { act, renderHook, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";

import type { pollAlignmentStatus } from "@/lib/aligner/client";
import type { AlignmentStatus } from "@/lib/aligner/status";

import {
  isAlignmentInProgress,
  useAlignmentProgress,
} from "./useAlignmentProgress";

type PollOptions = NonNullable<Parameters<typeof pollAlignmentStatus>[1]>;

function fakePoll(
  run: (
    jobId: string,
    options: PollOptions,
  ) => Promise<AlignmentStatus | null>,
) {
  return vi.fn(run) as unknown as typeof pollAlignmentStatus;
}

describe("useAlignmentProgress", () => {
  it("releases the gate when polling ends without a terminal state", async () => {
    let resolvePoll!: (status: AlignmentStatus) => void;
    const poll = fakePoll((_jobId, options) => {
      options.onStatus?.({ state: "aligning" });
      return new Promise((resolve) => {
        resolvePoll = resolve;
      });
    });
    const { result } = renderHook(() =>
      useAlignmentProgress(vi.fn(), { poll })
    );

    act(() => result.current.start("job-1"));
    await waitFor(() => expect(result.current.state).toBe("aligning"));
    expect(result.current.inProgress).toBe(true);

    await act(async () => {
      resolvePoll({ state: "aligning" });
    });

    await waitFor(() => expect(result.current.inProgress).toBe(false));
    expect(result.current.state).toBe("aligning");
  });

  it("releases the gate after a non-terminal poll under StrictMode", async () => {
    const poll = fakePoll((_jobId, options) => {
      options.onStatus?.({ state: "aligning" });
      return Promise.resolve({ state: "aligning" });
    });
    const { result } = renderHook(
      () => useAlignmentProgress(vi.fn(), { poll }),
      { wrapper: ({ children }) => <StrictMode>{children}</StrictMode> },
    );

    act(() => result.current.start("job-1"));
    await waitFor(() => expect(result.current.state).toBe("aligning"));
    await waitFor(() => expect(result.current.inProgress).toBe(false));
  });

  it("releases the gate when polling is aborted without a terminal state", async () => {
    const poll = fakePoll((_jobId, options) =>
      new Promise((resolve) => {
        options.onStatus?.({ state: "aligning" });
        options.signal?.addEventListener(
          "abort",
          () => resolve({ state: "aligning" }),
          { once: true },
        );
      })
    );
    const { result } = renderHook(() =>
      useAlignmentProgress(vi.fn(), { poll })
    );

    act(() => result.current.start("job-1"));
    await waitFor(() => expect(result.current.inProgress).toBe(true));
    act(() => result.current.abortPolling());
    await waitFor(() => expect(result.current.inProgress).toBe(false));
    expect(result.current.state).toBe("aligning");
  });

  it("emits once when queued or aligning becomes completed", async () => {
    let notify!: NonNullable<PollOptions["onStatus"]>;
    let resolvePoll!: (status: AlignmentStatus) => void;
    const words = [{ id: "c1w1", start: 0.1, end: 0.2 }];
    const poll = fakePoll((_jobId, options) => {
      notify = options.onStatus!;
      return new Promise((resolve) => {
        resolvePoll = resolve;
      });
    });
    const onCompleted = vi.fn();
    const { result } = renderHook(() =>
      useAlignmentProgress(onCompleted, { poll })
    );

    act(() => result.current.start("job-1"));
    act(() => notify({ state: "queued" }));
    await waitFor(() => expect(result.current.inProgress).toBe(true));
    act(() => notify({ state: "completed", words }));
    await waitFor(() => expect(result.current.state).toBe("completed"));
    expect(result.current.inProgress).toBe(false);
    expect(result.current.completionSignal).toBe(1);
    expect(onCompleted).toHaveBeenCalledWith(words);

    act(() => notify({ state: "completed", words }));
    await waitFor(() => expect(onCompleted).toHaveBeenCalledTimes(1));
    expect(result.current.completionSignal).toBe(1);
    await act(async () => resolvePoll({ state: "completed", words }));
  });

  it("resets on a project key change", async () => {
    const poll = fakePoll((_jobId, options) => {
      options.onStatus?.({ state: "aligning" });
      return new Promise<never>(() => undefined);
    });
    const { result, rerender } = renderHook(
      ({ resetKey }) => useAlignmentProgress(vi.fn(), { poll, resetKey }),
      { initialProps: { resetKey: "project-a" } },
    );

    act(() => result.current.start("job-1"));
    await waitFor(() => expect(result.current.inProgress).toBe(true));
    rerender({ resetKey: "project-b" });
    await waitFor(() => expect(result.current.state).toBeNull());
    expect(result.current.inProgress).toBe(false);
  });

  it("resets the gate when a new job starts", async () => {
    let resolveFirst!: (status: AlignmentStatus) => void;
    const poll = fakePoll((jobId, options) => {
      if (jobId === "job-1") {
        options.onStatus?.({ state: "aligning" });
        return new Promise((resolve) => {
          resolveFirst = resolve;
        });
      }
      options.onStatus?.({ state: "queued" });
      return new Promise<never>(() => undefined);
    });
    const { result } = renderHook(() =>
      useAlignmentProgress(vi.fn(), { poll })
    );

    act(() => result.current.start("job-1"));
    await waitFor(() => expect(result.current.inProgress).toBe(true));
    await act(async () => resolveFirst({ state: "aligning" }));
    await waitFor(() => expect(result.current.inProgress).toBe(false));

    act(() => result.current.start("job-2"));
    await waitFor(() => expect(result.current.inProgress).toBe(true));
    expect(result.current.state).toBe("queued");
  });

  it("only treats queued and aligning states as in progress", () => {
    expect(isAlignmentInProgress("queued", false)).toBe(true);
    expect(isAlignmentInProgress("aligning", false)).toBe(true);
    expect(isAlignmentInProgress("aligning", true)).toBe(false);
    for (const state of [
      "none",
      "completed",
      "failed",
      "expired",
      "cancelled",
      null,
    ] as const) {
      expect(isAlignmentInProgress(state, false)).toBe(false);
    }
  });
});
