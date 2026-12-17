import { describe, expect, it, vi } from "vitest";
import { resumeLatestTranscription } from "./client";

const id = "22222222-2222-4222-8222-000000000001";
function server(statuses: string[]) {
  let poll = 0;
  return (async (input: RequestInfo | URL) => {
    if (String(input).includes("latest-job")) return Response.json({ job: { id, status: "processing" } });
    const status = statuses[Math.min(poll++, statuses.length - 1)];
    return Response.json({ job: { id, status } });
  }) as typeof fetch;
}

describe("resuming a transcription after reopening a project", () => {
  it.each([
    ["processing", "transcribing"],
    ["queued", "transcribing"],
    ["waiting", "waiting"],
  ])("reports a job that is already %s", async (status, expected) => {
    const onProgress = vi.fn();
    await resumeLatestTranscription("p", {
      fetch: server([status, "cancelled"]),
      sleep: async () => {},
      onProgress,
    });
    expect(onProgress).toHaveBeenCalledTimes(1);
    expect(onProgress.mock.calls[0][0]).toBe(expected);
  });

  it("reports nothing for a job that had already ended by the first poll", async () => {
    const onProgress = vi.fn();
    await resumeLatestTranscription("p", { fetch: server(["cancelled"]), sleep: async () => {}, onProgress });
    expect(onProgress).not.toHaveBeenCalled();
  });
});
