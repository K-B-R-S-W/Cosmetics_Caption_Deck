"use client";
import { useSyncExternalStore } from "react";

export type EditorMode = "basic" | "advanced";

export const EDITOR_MODE_STORAGE_KEY = "captiondeck:editor-mode";
const listeners = new Set<() => void>();
/** Keeps the choice for this visit when storage is blocked. */
let fallback: EditorMode = "basic";

function read(): EditorMode {
  try {
    return localStorage.getItem(EDITOR_MODE_STORAGE_KEY) === "advanced" ? "advanced" : "basic";
  } catch {
    return fallback;
  }
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function setEditorMode(mode: EditorMode) {
  fallback = mode;
  try {
    localStorage.setItem(EDITOR_MODE_STORAGE_KEY, mode);
  } catch {
    // The switch still works; it just is not remembered.
  }
  listeners.forEach((listener) => listener());
}
/** Basic until the user picks Advanced; the choice is remembered in this browser. */
export function useEditorMode(): EditorMode {
  return useSyncExternalStore(subscribe, read, () => "basic");
}
