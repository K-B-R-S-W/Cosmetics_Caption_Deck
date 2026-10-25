"use client";

import React, { useSyncExternalStore } from "react";
import { SegmentedControl } from "../ui/SegmentedControl";
import { ThemePreference } from "@/lib/design/themeScript";

function subscribe(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  document.addEventListener("themechange", callback);
  return () => document.removeEventListener("themechange", callback);
}

function getSnapshot(): ThemePreference {
  if (typeof window !== "undefined") {
    const themeApi = (window as unknown as { CaptionDeckTheme?: { get: () => ThemePreference } }).CaptionDeckTheme;
    if (themeApi) return themeApi.get();
  }
  return "system";
}

function getServerSnapshot(): ThemePreference {
  return "system";
}

export function ThemeToggle({
  size = "sm",
  showIcons = false,
}: {
  size?: "sm" | "md";
  showIcons?: boolean;
}) {
  const pref = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const handleChange = (newPref: ThemePreference) => {
    if (typeof window !== "undefined") {
      const themeApi = (window as unknown as { CaptionDeckTheme?: { set: (p: ThemePreference) => void } }).CaptionDeckTheme;
      if (themeApi) themeApi.set(newPref);
    }
  };

  return (
    <SegmentedControl
      name="theme-preference"
      size={size}
      ariaLabel="Interface theme selection"
      value={pref}
      onChange={handleChange}
      options={[
        { value: "system", label: "System", icon: showIcons ? "◐" : undefined },
        { value: "light", label: "Light", icon: showIcons ? "☀" : undefined },
        { value: "dark", label: "Dark", icon: showIcons ? "☾" : undefined },
      ]}
    />
  );
}
