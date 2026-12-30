// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "@/lib/projects/projectMediaClient";
import { useStoredMedia } from "./useStoredMedia";

vi.mock("@/lib/projects/projectMediaClient", async (original) => ({
  ...(await original<typeof client>()),
  fetchMediaState: vi.fn(),
  downloadVideo: vi.fn(),
  uploadVideo: vi.fn(),
  uploadThumbnail: vi.fn(),
}));
const m = vi.mocked(client);

const stored = { size: 10, type: "video/mp4" as const, name: "clip.mp4", lastModified: 1000, url: "https://bucket/clip" };
const local = new File([new Uint8Array(10)], "clip.mp4", { type: "video/mp4", lastModified: 1000 });
const other = new File([new Uint8Array(20)], "other.mp4", { type: "video/mp4", lastModified: 2000 });
const remote = (media: typeof stored | null, thumbnailUrl: string | null = null) => ({ enabled: true, media, thumbnailUrl });

type Props = { videoFile: File | null; sourcePhase: string; enabled?: boolean; useStoredWhenPermissionNeeded?: boolean };
function mount(initial: Props) {
  const pick = vi.fn();
  const hook = renderHook((props: Props) => useStoredMedia({ projectId: "p1", pick, enabled: true, ...props }), { initialProps: initial });
  return { ...hook, pick };
}
// Let the lookup finish and React run its effects first, then let the settle timer elapse.
const settle = async () => {
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
};

const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  m.downloadVideo.mockResolvedValue(local);
  m.uploadVideo.mockResolvedValue(undefined);
  m.uploadThumbnail.mockResolvedValue(undefined);
});
afterEach(() => vi.useRealTimers());

describe("on a device with no local copy", () => {
  it("downloads the stored video and attaches it like a picked file", async () => {
    m.fetchMediaState.mockResolvedValue(remote(stored));
    const { pick, result } = mount({ videoFile: null, sourcePhase: "unavailable" });
    await settle();
    expect(m.downloadVideo).toHaveBeenCalledTimes(1);
    expect(pick).toHaveBeenCalledWith(local);
    expect(result.current.status).toEqual({ phase: "idle" });
  });

  it("starts again when the download is stopped part way, instead of loading forever", async () => {
    m.fetchMediaState.mockResolvedValue(remote(stored));
    // The first download never finishes until it is aborted, like one cut off by a re-render.
    m.downloadVideo.mockImplementationOnce((_media, _progress, signal) => new Promise((_resolve, reject) => {
      signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    }));
    const { rerender, pick, result } = mount({ videoFile: null, sourcePhase: "unavailable", useStoredWhenPermissionNeeded: true });
    await settle();
    expect(result.current.status).toEqual({ phase: "restoring", progress: 0 });
    rerender({ videoFile: null, sourcePhase: "permission-needed", useStoredWhenPermissionNeeded: true });
    await settle();
    expect(m.downloadVideo).toHaveBeenCalledTimes(2);
    expect(pick).toHaveBeenCalledWith(local);
    expect(result.current.status).toEqual({ phase: "idle" });
  });

  it("stops saying it is loading when the restored video is detached later", async () => {
    m.fetchMediaState.mockResolvedValue(remote(stored));
    const { rerender, result } = mount({ videoFile: null, sourcePhase: "unavailable", useStoredWhenPermissionNeeded: true });
    expect(result.current.expecting).toBe(false);
    await settle();
    rerender({ videoFile: local, sourcePhase: "attached", useStoredWhenPermissionNeeded: true });
    await settle();
    rerender({ videoFile: null, sourcePhase: "unavailable", useStoredWhenPermissionNeeded: true });
    await settle();
    expect(m.downloadVideo).toHaveBeenCalledTimes(1);
    expect(result.current.expecting).toBe(false);
  });

  it("does not upload the video it just restored", async () => {
    m.fetchMediaState.mockResolvedValue(remote(stored));
    const { rerender } = mount({ videoFile: null, sourcePhase: "unavailable" });
    await settle();
    rerender({ videoFile: local, sourcePhase: "attached" });
    await settle();
    expect(m.uploadVideo).not.toHaveBeenCalled();
  });

  it("waits for the local check and does not download when a local copy attaches meanwhile", async () => {
    m.fetchMediaState.mockResolvedValue(remote(stored));
    const { rerender, pick } = mount({ videoFile: null, sourcePhase: "unavailable" });
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    rerender({ videoFile: local, sourcePhase: "attached" });
    await settle();
    expect(m.downloadVideo).not.toHaveBeenCalled();
    expect(pick).not.toHaveBeenCalled();
  });

  it("leaves a returning device to its own reconnect when it only needs permission", async () => {
    m.fetchMediaState.mockResolvedValue(remote(stored));
    mount({ videoFile: null, sourcePhase: "permission-needed" });
    await settle();
    expect(m.downloadVideo).not.toHaveBeenCalled();
  });

  it("the new editor uses the stored copy when a remembered local file only needs permission", async () => {
    m.fetchMediaState.mockResolvedValue(remote(stored));
    const { pick } = mount({ videoFile: null, sourcePhase: "permission-needed", useStoredWhenPermissionNeeded: true });
    await settle();
    expect(m.downloadVideo).toHaveBeenCalledTimes(1);
    expect(pick).toHaveBeenCalledTimes(1);
  });

  it("says a saved video is on its way while nothing is attached, and stops if the download fails", async () => {
    m.fetchMediaState.mockResolvedValue(remote(stored));
    m.downloadVideo.mockRejectedValue(new Error("network"));
    const { result } = mount({ videoFile: null, sourcePhase: "permission-needed", useStoredWhenPermissionNeeded: true });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(result.current.expecting).toBe(true);
    await settle();
    expect(result.current.expecting).toBe(true);
    await wait(7000);
    expect(result.current.expecting).toBe(false);
  });

  it("is not expecting a saved video in the classic editor", async () => {
    m.fetchMediaState.mockResolvedValue(remote(stored));
    const { result } = mount({ videoFile: null, sourcePhase: "unavailable" });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(result.current.expecting).toBe(false);
  });

  it("asks again when looking up the saved video fails, so it still comes back", async () => {
    m.fetchMediaState.mockRejectedValueOnce(new Error("503")).mockRejectedValueOnce(new Error("503")).mockResolvedValue(remote(stored));
    const { pick } = mount({ videoFile: null, sourcePhase: "unavailable" });
    await wait(1000); await wait(3000); await settle();
    expect(pick).toHaveBeenCalledWith(local);
  });

  it("the new editor uses the stored copy when the remembered local file cannot be read any more", async () => {
    m.fetchMediaState.mockResolvedValue(remote(stored));
    const { pick } = mount({ videoFile: null, sourcePhase: "error", useStoredWhenPermissionNeeded: true });
    await settle();
    expect(pick).toHaveBeenCalledWith(local);
  });

  it("gets a fresh link for another try, and carries on when back online after giving up", async () => {
    m.fetchMediaState.mockResolvedValueOnce(remote(stored)).mockResolvedValue(remote({ ...stored, url: "https://bucket/fresh" }));
    m.downloadVideo.mockRejectedValue(new Error("DOWNLOAD_FAILED"));
    const { pick, result } = mount({ videoFile: null, sourcePhase: "unavailable" });
    await settle(); await wait(7000);
    expect(m.downloadVideo.mock.calls[1][0].url).toBe("https://bucket/fresh");
    expect(result.current.status).toMatchObject({ phase: "error" });
    m.downloadVideo.mockResolvedValue(local);
    act(() => { window.dispatchEvent(new Event("online")); });
    await settle();
    expect(pick).toHaveBeenCalledWith(local);
  });

  it("says so and does not retry in a loop when the download fails", async () => {
    m.fetchMediaState.mockResolvedValue(remote(stored));
    m.downloadVideo.mockRejectedValue(new Error("DOWNLOAD_FAILED"));
    const { result } = mount({ videoFile: null, sourcePhase: "unavailable" });
    await settle();
    await wait(60_000);
    expect(m.downloadVideo).toHaveBeenCalledTimes(3);
    expect(result.current.status).toMatchObject({ phase: "error" });
  });
});

describe("with a local video attached", () => {
  it("uploads it once when nothing is stored", async () => {
    m.fetchMediaState.mockResolvedValue(remote(null));
    const { result, rerender } = mount({ videoFile: local, sourcePhase: "attached" });
    await settle();
    rerender({ videoFile: local, sourcePhase: "attached" });
    await settle();
    expect(m.uploadVideo).toHaveBeenCalledTimes(1);
    expect(m.uploadVideo.mock.calls[0][1]).toBe(local);
    expect(result.current.status).toEqual({ phase: "saved" });
  });

  it("does not upload what is already stored", async () => {
    m.fetchMediaState.mockResolvedValue(remote(stored));
    mount({ videoFile: local, sourcePhase: "attached" });
    await settle();
    expect(m.uploadVideo).not.toHaveBeenCalled();
  });

  it("replaces the stored video when a different file is attached", async () => {
    m.fetchMediaState.mockResolvedValue(remote(stored));
    mount({ videoFile: other, sourcePhase: "attached" });
    await settle();
    expect(m.uploadVideo).toHaveBeenCalledTimes(1);
  });

  it("does not upload before the video is attached, or when storage is off", async () => {
    m.fetchMediaState.mockResolvedValue(remote(null));
    mount({ videoFile: local, sourcePhase: "checking" });
    await settle();
    m.fetchMediaState.mockResolvedValue({ enabled: false, media: null, thumbnailUrl: null });
    mount({ videoFile: local, sourcePhase: "attached" });
    await settle();
    expect(m.uploadVideo).not.toHaveBeenCalled();
  });

  it("skips files that cannot be stored, such as an unsupported type", async () => {
    m.fetchMediaState.mockResolvedValue(remote(null));
    mount({ videoFile: new File([new Uint8Array(5)], "a.avi", { type: "video/x-msvideo" }), sourcePhase: "attached" });
    await settle();
    expect(m.uploadVideo).not.toHaveBeenCalled();
  });

  it("keeps working and reports it when the upload fails", async () => {
    m.fetchMediaState.mockResolvedValue(remote(null));
    m.uploadVideo.mockRejectedValue(new Error("UPLOAD_FAILED"));
    const { result } = mount({ videoFile: local, sourcePhase: "attached" });
    await settle();
    await wait(60_000);
    expect(m.uploadVideo).toHaveBeenCalledTimes(4);
    const failed = result.current.status;
    expect(failed).toMatchObject({ phase: "error", message: expect.stringContaining("still on your device") });
    // "Try again" sends the same file.
    m.uploadVideo.mockResolvedValue(undefined);
    act(() => { if (failed.phase === "error") failed.retry(); });
    await settle();
    expect(m.uploadVideo).toHaveBeenCalledTimes(5);
    expect(result.current.status).toEqual({ phase: "saved" });
  });

  it("asks before leaving while the video is being saved, and not afterwards", async () => {
    m.fetchMediaState.mockResolvedValue(remote(null));
    let done = () => {};
    m.uploadVideo.mockReturnValue(new Promise((resolve) => { done = resolve; }));
    mount({ videoFile: local, sourcePhase: "attached" });
    await settle();
    const leave = () => { const event = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; };
    expect(leave()).toBe(true);
    await act(async () => { done(); });
    expect(leave()).toBe(false);
  });
});

describe("thumbnails", () => {
  const image = new Blob(["x"], { type: "image/jpeg" });
  it("sends one when none is stored, once per session", async () => {
    m.fetchMediaState.mockResolvedValue(remote(stored, null));
    const { result } = mount({ videoFile: local, sourcePhase: "attached" });
    await settle();
    result.current.sendThumbnail?.(image);
    result.current.sendThumbnail?.(image);
    expect(m.uploadThumbnail).toHaveBeenCalledTimes(1);
  });
  it("keeps the stored one when it already exists", async () => {
    m.fetchMediaState.mockResolvedValue(remote(stored, "https://bucket/thumb"));
    const { result } = mount({ videoFile: local, sourcePhase: "attached" });
    await settle();
    result.current.sendThumbnail?.(image);
    expect(m.uploadThumbnail).not.toHaveBeenCalled();
  });
  it("is unavailable when storage is off", async () => {
    m.fetchMediaState.mockResolvedValue({ enabled: false, media: null, thumbnailUrl: null });
    const { result } = mount({ videoFile: local, sourcePhase: "attached" });
    await settle();
    expect(result.current.sendThumbnail).toBeUndefined();
  });
});
