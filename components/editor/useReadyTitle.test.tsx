// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useReadyTitle } from "./useReadyTitle";

const ORIGINAL_TITLE = "CaptionDeck — Cosmetics.lk";

describe("useReadyTitle", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.title = ORIGINAL_TITLE;
  });

  afterEach(() => {
    vi.useRealTimers();
    document.title = ORIGINAL_TITLE;
  });

  it("prefixes the title on a completion signal and restores after 30 seconds", () => {
    const { rerender } = renderHook(
      ({ signal }) => useReadyTitle(signal),
      { initialProps: { signal: 0 } },
    );
    expect(document.title).toBe(ORIGINAL_TITLE);

    rerender({ signal: 1 });
    expect(document.title).toBe(`✓ Ready — ${ORIGINAL_TITLE}`);

    act(() => {
      vi.advanceTimersByTime(29_999);
    });
    expect(document.title).toBe(`✓ Ready — ${ORIGINAL_TITLE}`);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(document.title).toBe(ORIGINAL_TITLE);
  });

  it("restores on the next pointer or keyboard interaction", () => {
    const { rerender, unmount } = renderHook(
      ({ signal }) => useReadyTitle(signal),
      { initialProps: { signal: 0 } },
    );
    rerender({ signal: 1 });
    expect(document.title).toBe(`✓ Ready — ${ORIGINAL_TITLE}`);

    act(() => {
      window.dispatchEvent(new Event("pointerdown"));
    });
    expect(document.title).toBe(ORIGINAL_TITLE);

    rerender({ signal: 2 });
    expect(document.title).toBe(`✓ Ready — ${ORIGINAL_TITLE}`);
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
    });
    expect(document.title).toBe(ORIGINAL_TITLE);
    unmount();
  });

  it("restores on unmount and when the project key changes", () => {
    const { rerender, unmount } = renderHook(
      ({ signal, resetKey }) => useReadyTitle(signal, resetKey),
      { initialProps: { signal: 0, resetKey: "project-a" } },
    );
    rerender({ signal: 1, resetKey: "project-a" });
    expect(document.title).toBe(`✓ Ready — ${ORIGINAL_TITLE}`);

    rerender({ signal: 1, resetKey: "project-b" });
    expect(document.title).toBe(ORIGINAL_TITLE);

    rerender({ signal: 2, resetKey: "project-b" });
    expect(document.title).toBe(`✓ Ready — ${ORIGINAL_TITLE}`);
    unmount();
    expect(document.title).toBe(ORIGINAL_TITLE);
  });

  it("arms and restores under StrictMode effect replay", () => {
    const { rerender, unmount } = renderHook(
      ({ signal }) => useReadyTitle(signal),
      {
        initialProps: { signal: 0 },
        wrapper: ({ children }) => <StrictMode>{children}</StrictMode>,
      },
    );
    rerender({ signal: 1 });
    expect(document.title).toBe(`✓ Ready — ${ORIGINAL_TITLE}`);
    unmount();
    expect(document.title).toBe(ORIGINAL_TITLE);
  });

  it("does not overwrite a title changed by the page while armed", () => {
    const { rerender } = renderHook(
      ({ signal }) => useReadyTitle(signal),
      { initialProps: { signal: 0 } },
    );
    rerender({ signal: 1 });
    document.title = "Another title";
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(document.title).toBe("Another title");
  });
});
