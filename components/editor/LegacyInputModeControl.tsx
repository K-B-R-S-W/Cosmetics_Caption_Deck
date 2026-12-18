"use client";

import React, { useEffect } from "react";

import { matchShortcut, prettyCombo } from "@/lib/editor/shortcuts";
import { useShortcutBindings } from "./useShortcutBindings";

type LegacyInputModeControlProps = Readonly<{
  enabled: boolean;
  onChange: (enabled: boolean) => void;
  singlish?: boolean;
  onSinglishChange?: (enabled: boolean) => void;
}>;

export function LegacyInputModeControl({ enabled, onChange, singlish = false, onSinglishChange }: LegacyInputModeControlProps) {
  const { bindings } = useShortcutBindings();
  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      const action = matchShortcut(bindings, event);
      if (action === "toggleLegacyTyping") {
        event.preventDefault();
        onChange(!enabled);
      } else if (action === "toggleSinglish" && onSinglishChange) {
        event.preventDefault();
        onSinglishChange(!singlish);
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [bindings, enabled, onChange, onSinglishChange, singlish]);

  return (
    <div className="cd-legacy-mode-control" data-options={onSinglishChange ? 3 : 2} role="group" aria-label="Caption typing mode">
      <span className="cd-panel-desc">Source layout</span>
      <button
        type="button"
        aria-pressed={!enabled && !singlish}
        aria-label="Unicode / English"
        onClick={() => { onChange(false); onSinglishChange?.(false); }}
      >
        <span>Unicode</span>
        <small>English</small>
      </button>
      <button
        type="button"
        aria-pressed={enabled}
        onClick={() => onChange(true)}
      >
        <span>Legacy FM</span>
        <small>FM Abhaya</small>
      </button>
      {onSinglishChange && (
        <button type="button" aria-pressed={singlish} title="Type ayubowan and press space to get ආයුබෝවන්" onClick={() => onSinglishChange(true)}>
          <span>Singlish</span>
          <small>ayubowan</small>
        </button>
      )}
      <span className="cd-panel-desc cd-font-hint">
        Shortcut: {prettyCombo(bindings.toggleLegacyTyping)}{onSinglishChange ? `, ${prettyCombo(bindings.toggleSinglish)}` : ""}
      </span>
    </div>
  );
}
