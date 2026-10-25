"use client";

import React, { useEffect } from "react";

type LegacyInputModeControlProps = Readonly<{
  enabled: boolean;
  onChange: (enabled: boolean) => void;
}>;

export function LegacyInputModeControl({ enabled, onChange }: LegacyInputModeControlProps) {
  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (!event.altKey || !event.shiftKey || event.code !== "KeyF") return;
      event.preventDefault();
      onChange(!enabled);
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [enabled, onChange]);

  return (
    <div className="cd-legacy-mode-control" role="group" aria-label="Caption typing mode">
      <span className="cd-panel-desc">Source layout</span>
      <button
        type="button"
        aria-pressed={!enabled}
        onClick={() => onChange(false)}
      >
        Unicode / English
      </button>
      <button
        type="button"
        aria-pressed={enabled}
        onClick={() => onChange(true)}
      >
        <span>Legacy FM</span>
        <small>FM Abhaya</small>
      </button>
      <span className="cd-panel-desc">Shortcut: Alt+Shift+F</span>
    </div>
  );
}
