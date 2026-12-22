// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const readThumbnail = vi.fn();
vi.mock("@/lib/projects/projectThumbnails", () => ({ readThumbnail: (...args: unknown[]) => readThumbnail(...args) }));
import { useVideoFrame } from "./useVideoFrame";

// jsdom never loads images, so loading is finished by hand.
let images: HTMLImageElement[] = [];
beforeEach(() => {
  images = [];
  URL.createObjectURL = vi.fn((blob: Blob) => `blob:${(blob as Blob & { tag?: string }).tag ?? "x"}`);
  URL.revokeObjectURL = vi.fn();
  vi.stubGlobal("Image", class extends window.Image { constructor() { super(); images.push(this); } });
});
afterEach(() => { vi.unstubAllGlobals(); readThumbnail.mockReset(); });

const tagged = (tag: string) => Object.assign(new Blob(["x"]), { tag });

describe("useVideoFrame", () => {
  it("shows the stored frame, then each new capture", async () => {
    readThumbnail.mockResolvedValue(tagged("stored"));
    const { result } = renderHook(() => useVideoFrame("acc", "proj"));
    await waitFor(() => expect(images).toHaveLength(1));
    act(() => { images[0].onload?.(new Event("load")); });
    expect(result.current.frame?.src).toBe("blob:stored");

    act(() => result.current.onCapture(tagged("paused")));
    await waitFor(() => expect(images).toHaveLength(2));
    act(() => { images[1].onload?.(new Event("load")); });
    expect(result.current.frame?.src).toBe("blob:paused");
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:stored");
  });

  it("does nothing without an account, and a stored frame never replaces a newer capture", async () => {
    const off = renderHook(() => useVideoFrame(undefined, "proj"));
    expect(readThumbnail).not.toHaveBeenCalled();
    expect(off.result.current.frame).toBeNull();

    let resolve: (blob: Blob) => void = () => undefined;
    readThumbnail.mockReturnValue(new Promise<Blob>((done) => { resolve = done; }));
    const { result } = renderHook(() => useVideoFrame("acc", "proj"));
    act(() => result.current.onCapture(tagged("fresh")));
    await act(async () => { resolve(tagged("old")); });
    await waitFor(() => expect(images.length).toBeGreaterThan(0));
    expect(images.at(-1)?.src).toBe("blob:fresh");
  });
});
