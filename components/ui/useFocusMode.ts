"use client";

import { useEffect } from "react";

/** How long after a key press a focus change still counts as made by that key. */
const KEY_FOCUS_WINDOW_MS = 120;

/**
 * Marks the page as used by pointer or by keyboard, on <html data-focus-mode>.
 *
 * Browsers show a focus ring on a clicked button as soon as any key is pressed, so in an editor
 * full of shortcuts (Space, arrows, Ctrl+Z) the last button clicked keeps lighting up. With this,
 * rings are hidden after a mouse or touch press and come back with Tab, or when a key moves focus.
 */
export function useFocusMode(enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const root = document.documentElement;
    let lastKeyAt = -Infinity;
    const set = (mode: "pointer" | "keyboard") => { if (root.dataset.focusMode !== mode) root.dataset.focusMode = mode; };
    const onPointer = () => set("pointer");
    const onKey = (event: KeyboardEvent) => {
      lastKeyAt = performance.now();
      if (event.key === "Tab") set("keyboard");
    };
    const onFocus = () => { if (performance.now() - lastKeyAt < KEY_FOCUS_WINDOW_MS) set("keyboard"); };
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("focusin", onFocus, true);
    return () => {
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("focusin", onFocus, true);
      delete root.dataset.focusMode;
    };
  }, [enabled]);
}
