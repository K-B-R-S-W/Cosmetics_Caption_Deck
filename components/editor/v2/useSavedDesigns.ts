"use client";

import { useCallback, useEffect, useState } from "react";
import { resolveSavedDesign, type SavedDesign } from "@/lib/captions/design";

export type SavedEntry = Readonly<{ id: string; name: string; design: SavedDesign }>;
export type SavedStore = Readonly<{
  /** Where designs are kept: the account, or this browser until the account store is switched on. */
  where: "loading" | "account" | "browser";
  designs: readonly SavedEntry[];
  error: string | null;
  save: (name: string, design: SavedDesign) => Promise<boolean>;
  remove: (id: string) => Promise<void>;
}>;

const BROWSER_KEY = "captiondeck:saved-designs";
/** The single design the first version kept in the browser. */
const OLD_KEY = "captiondeck:saved-design";
const MAX = 50;

function readBrowser(): SavedEntry[] {
  try {
    const list = JSON.parse(window.localStorage.getItem(BROWSER_KEY) ?? "[]") as unknown;
    const entries = (Array.isArray(list) ? list : []).flatMap((item): SavedEntry[] => {
      const entry = item as { id?: unknown; name?: unknown; design?: unknown } | null;
      const design = resolveSavedDesign(entry?.design);
      return entry && typeof entry.id === "string" && typeof entry.name === "string" && design ? [{ id: entry.id, name: entry.name.slice(0, 60), design }] : [];
    });
    const old = window.localStorage.getItem(OLD_KEY);
    const oldDesign = old ? resolveSavedDesign(JSON.parse(old)) : null;
    if (oldDesign && !entries.some((entry) => entry.id === "old")) entries.push({ id: "old", name: "My saved design", design: oldDesign });
    return entries.slice(0, MAX);
  } catch {
    return [];
  }
}

function writeBrowser(entries: readonly SavedEntry[]) {
  try {
    window.localStorage.setItem(BROWSER_KEY, JSON.stringify(entries.slice(0, MAX)));
    if (!entries.some((entry) => entry.id === "old")) window.localStorage.removeItem(OLD_KEY);
  } catch { /* private window */ }
}

export function useSavedDesigns(): SavedStore {
  const [where, setWhere] = useState<SavedStore["where"]>("loading");
  const [designs, setDesigns] = useState<readonly SavedEntry[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/saved-designs", { cache: "no-store" }).then(async (response) => {
      const body = await response.json().catch(() => null) as { designs?: SavedEntry[] } | null;
      if (!live) return;
      if (response.ok && body?.designs) { setWhere("account"); setDesigns(body.designs); return; }
      setWhere("browser");
      setDesigns(readBrowser());
    }).catch(() => { if (live) { setWhere("browser"); setDesigns(readBrowser()); } });
    return () => { live = false; };
  }, []);

  const save = useCallback(async (name: string, design: SavedDesign) => {
    setError(null);
    const clean = name.trim().replace(/\s+/gu, " ").slice(0, 60);
    if (!clean) { setError("Give the design a name."); return false; }
    if (where === "account") {
      const response = await fetch("/api/saved-designs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: clean, design }) }).catch(() => null);
      const body = await response?.json().catch(() => null) as { design?: SavedEntry; error?: string } | null;
      if (!response?.ok || !body?.design) { setError(body?.error ?? "Could not save. Try again."); return false; }
      const saved = body.design;
      setDesigns((list) => [saved, ...list.filter((item) => item.id !== saved.id && item.name !== saved.name)]);
      return true;
    }
    const current = readBrowser();
    if (!current.some((item) => item.name === clean) && current.length >= MAX) { setError(`You can keep up to ${MAX} designs. Delete one first.`); return false; }
    const next = [{ id: `b${Date.now().toString(36)}`, name: clean, design }, ...current.filter((item) => item.name !== clean)];
    writeBrowser(next);
    setDesigns(next);
    return true;
  }, [where]);

  const remove = useCallback(async (id: string) => {
    setError(null);
    if (where === "account") {
      const response = await fetch(`/api/saved-designs/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
      if (!response?.ok) { setError("Could not delete. Try again."); return; }
      setDesigns((list) => list.filter((item) => item.id !== id));
      return;
    }
    const next = readBrowser().filter((item) => item.id !== id);
    writeBrowser(next);
    setDesigns(next);
  }, [where]);

  return { where, designs, error, save, remove };
}
