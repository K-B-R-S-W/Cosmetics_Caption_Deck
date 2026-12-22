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
    expect(result.current.expecting).toBe(false);
  });

  it("is not expecting a saved video in the classic editor", async () => {
    m.fetchMediaState.mockResolvedValue(remote(stored));
    const { result } = mount({ videoFile: null, sourcePhase: "unavailable" });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(result.current.expecting).toBe(false);
  });

  it("says so and does not retry in a loop when the download fails", async () => {
    m.fetchMediaState.mockResolvedValue(remote(stored));
    m.downloadVideo.mockRejectedValue(new Error("DOWNLOAD_FAILED"));
    const { result } = mount({ videoFile: null, sourcePhase: "unavailable" });
    await settle();
    await settle();
    expect(m.downloadVideo).toHaveBeenCalledTimes(1);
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
    expect(result.current.status).toMatchObject({ phase: "error", message: expect.stringContaining("still on your device") });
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
