// @vitest-environment jsdom
import { fireEvent, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useFocusMode } from "./useFocusMode";

const mode = () => document.documentElement.dataset.focusMode;
afterEach(() => { vi.useRealTimers(); delete document.documentElement.dataset.focusMode; });

describe("useFocusMode", () => {
  it("a mouse press hides rings; a shortcut key alone does not bring them back", () => {
    renderHook(() => useFocusMode());
    const button = document.body.appendChild(document.createElement("button"));
    fireEvent.pointerDown(button);
    button.focus();
    expect(mode()).toBe("pointer");
    fireEvent.keyDown(window, { key: " " });
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(mode()).toBe("pointer");
    button.remove();
  });

  it("Tab, or a key that moves focus, brings rings back", () => {
    vi.useFakeTimers();
    renderHook(() => useFocusMode());
    const [first, second] = [0, 1].map(() => document.body.appendChild(document.createElement("button")));
    fireEvent.pointerDown(first);
    fireEvent.keyDown(window, { key: "Tab" });
    expect(mode()).toBe("keyboard");

    fireEvent.pointerDown(first);
    first.focus();
    fireEvent.keyDown(window, { key: "ArrowDown" });
    second.focus();
    expect(mode()).toBe("keyboard");

    // Focus moved long after a key, by the page itself, is not keyboard use.
    fireEvent.pointerDown(first);
    fireEvent.keyDown(window, { key: "Shift" });
    vi.advanceTimersByTime(500);
    first.focus();
    expect(mode()).toBe("pointer");
    first.remove(); second.remove();
  });

  it("does nothing when off, and cleans up", () => {
    const off = renderHook(() => useFocusMode(false));
    fireEvent.pointerDown(document.body);
    expect(mode()).toBeUndefined();
    off.unmount();
    const on = renderHook(() => useFocusMode());
    fireEvent.pointerDown(document.body);
    expect(mode()).toBe("pointer");
    on.unmount();
    expect(mode()).toBeUndefined();
  });
});
