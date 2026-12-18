"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
  SHORTCUT_STORAGE_KEY, loadOverrides, resolveBindings, type Overrides, type ShortcutAction,
} from "@/lib/editor/shortcuts";

const listeners = new Set<() => void>();

function read(): string {
  try { return localStorage.getItem(SHORTCUT_STORAGE_KEY) ?? ""; } catch { return ""; }
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => { listeners.delete(listener); window.removeEventListener("storage", listener); };
}
function write(overrides: Overrides) {
  try {
    if (Object.keys(overrides).length === 0) localStorage.removeItem(SHORTCUT_STORAGE_KEY);
    else localStorage.setItem(SHORTCUT_STORAGE_KEY, JSON.stringify(overrides));
  } catch { /* private mode: the change lasts until the page closes */ }
  for (const listener of listeners) listener();
}

/** The current keys for each editor action, shared by every component and every tab. */
export function useShortcutBindings() {
  const raw = useSyncExternalStore(subscribe, read, () => "");
  const overrides = useMemo(() => loadOverrides({ getItem: () => raw || null }), [raw]);
  const bindings = useMemo(() => resolveBindings(overrides), [overrides]);
  const setBinding = useCallback((action: ShortcutAction, combo: string) => write({ ...overrides, [action]: combo }), [overrides]);
  const resetBinding = useCallback((action: ShortcutAction) => {
    const next = { ...overrides };
    delete next[action];
    write(next);
  }, [overrides]);
  const resetAll = useCallback(() => write({}), []);
  return { bindings, overrides, setBinding, resetBinding, resetAll };
}
