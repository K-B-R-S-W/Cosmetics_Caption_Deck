import { describe, expect, it, vi } from "vitest";

import {
  ALIGNMENT_MAX_POLL_MS,
  fetchAlignmentStatus,
  pollAlignmentStatus,
} from "./client";
import type { AlignmentStatus } from "./status";

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function fakeClock() {
  let now = 0;
  return {
    now: () => now,
    async sleep(ms: number) {
      now += ms;
    },
  };
}

describe("fetchAlignmentStatus", () => {
  it("requests the status route with no-store and parses completed words", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({
      state: "completed",
      words: [{ id: "c1w1", start: 0.1, end: 0.2 }],
    }));
    const status = await fetchAlignmentStatus("job-1", { fetch: fetchMock });
    expect(status).toEqual({
      state: "completed",
      words: [{ id: "c1w1", start: 0.1, end: 0.2 }],
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/transcription/jobs/job-1/alignment",
      expect.objectContaining({ method: "GET", cache: "no-store" }),
    );
  });

  it("returns null for HTTP failures, malformed JSON and network errors", async () => {
    expect(await fetchAlignmentStatus("job-1", {
      fetch: vi.fn().mockResolvedValue(jsonResponse({}, 500)),
    })).toBeNull();
    expect(await fetchAlignmentStatus("job-1", {
      fetch: vi.fn().mockResolvedValue(new Response("not json", { status: 200 })),
    })).toBeNull();
    expect(await fetchAlignmentStatus("job-1", {
      fetch: vi.fn().mockRejectedValue(new Error("offline")),
    })).toBeNull();
  });
});

describe("pollAlignmentStatus", () => {
  it("continues from queued to completed and reports each state", async () => {
    const clock = fakeClock();
    const statuses: AlignmentStatus[] = [
      { state: "queued" },
      { state: "aligning" },
      { state: "completed", words: [{ id: "c1w1", start: 0, end: 1 }] },
    ];
    const fetchMock = vi.fn(async () => jsonResponse(statuses.shift()));
    const seen: string[] = [];
    const result = await pollAlignmentStatus("job-1", {
      fetch: fetchMock,
      sleep: clock.sleep,
      now: clock.now,
      onStatus: (status) => seen.push(status.state),
    });
    expect(result?.state).toBe("completed");
    expect(seen).toEqual(["queued", "aligning", "completed"]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("retries a none answer three times at two seconds and then stops", async () => {
    const clock = fakeClock();
    const fetchMock = vi.fn(async () => jsonResponse({ state: "none" }));
    const started = clock.now();
    const result = await pollAlignmentStatus("job-1", {
      fetch: fetchMock,
      sleep: clock.sleep,
      now: clock.now,
    });
    expect(result?.state).toBe("none");
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(clock.now() - started).toBe(6_000);
  });

  it("stops on failed and expired states", async () => {
    for (const state of ["failed", "expired"] as const) {
      const clock = fakeClock();
      const fetchMock = vi.fn(async () => jsonResponse({ state }));
      const result = await pollAlignmentStatus("job-1", {
        fetch: fetchMock,
        sleep: clock.sleep,
        now: clock.now,
      });
      expect(result?.state).toBe(state);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  });

  it("stops after the 35 minute cap", async () => {
    const clock = fakeClock();
    const fetchMock = vi.fn(async () => jsonResponse({ state: "aligning" }));
    const result = await pollAlignmentStatus("job-1", {
      fetch: fetchMock,
      sleep: clock.sleep,
      now: clock.now,
    });
    expect(result?.state).toBe("aligning");
    expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
    expect(clock.now()).toBeGreaterThanOrEqual(ALIGNMENT_MAX_POLL_MS);
  });

  it("does not request after abort", async () => {
    const clock = fakeClock();
    const controller = new AbortController();
    controller.abort();
    const fetchMock = vi.fn();
    const result = await pollAlignmentStatus("job-1", {
      fetch: fetchMock,
      sleep: clock.sleep,
      now: clock.now,
      signal: controller.signal,
    });
    expect(result).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
