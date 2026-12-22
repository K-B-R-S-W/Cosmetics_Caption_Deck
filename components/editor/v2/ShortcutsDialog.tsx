"use client";

import React, { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ModalDialog } from "@/components/ui/ModalDialog";
import {
  DEFAULT_BINDINGS, FIXED_SHORTCUTS, SHORTCUTS, checkBinding, comboFromEvent, matchShortcut, prettyCombo,
  type ShortcutAction,
} from "@/lib/editor/shortcuts";
import { useShortcutBindings } from "../useShortcutBindings";

const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/u.test(navigator.platform);

/** A keyboard button in the top bar, "?" anywhere, and the page that lists, changes and resets every key. */
export function ShortcutsButton() {
  const [open, setOpen] = useState(false);
  const [recording, setRecording] = useState<ShortcutAction | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const { bindings, overrides, setBinding, resetBinding, resetAll } = useShortcutBindings();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (recording) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable)) return;
      if (matchShortcut(bindings, event) === "openShortcuts") {
        event.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [bindings, recording]);

  useEffect(() => {
    if (!recording) return;
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") { setRecording(null); setProblem(null); return; }
      const combo = comboFromEvent(event);
      if (!combo) return;
      const check = checkBinding(bindings, recording, combo);
      if (!check.ok) { setProblem(check.reason); return; }
      setBinding(recording, combo);
      setRecording(null);
      setProblem(null);
    };
    // Capture phase, so the editor's own handlers do not act on the key being recorded.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [bindings, recording, setBinding]);

  const close = () => { setOpen(false); setRecording(null); setProblem(null); };
  const groups = [...new Set([...SHORTCUTS.map((s) => s.group), ...FIXED_SHORTCUTS.map((s) => s.group)])];

  return (
    <>
      <button type="button" className="cd-shortcuts-button" aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" onClick={() => setOpen(true)}>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2.5" y="6" width="19" height="12" rx="2.5" />
          <path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M7 14h10" />
        </svg>
      </button>
      <ModalDialog isOpen={open} onClose={close} title="Keyboard shortcuts" className="cd-shortcuts-dialog">
        {groups.map((group) => (
          <section key={group} className="cd-shortcuts-group" aria-label={group}>
            <h3>{group}</h3>
            <ul>
              {SHORTCUTS.filter((s) => s.group === group).map((shortcut) => {
                const changed = overrides[shortcut.action] !== undefined;
                const isRecording = recording === shortcut.action;
                return (
                  <li key={shortcut.action}>
                    <span>{shortcut.label}</span>
                    <span className="cd-shortcuts-keys">
                      <button
                        type="button"
                        className="cd-shortcuts-key"
                        data-recording={isRecording || undefined}
                        aria-label={`${shortcut.label}: ${prettyCombo(bindings[shortcut.action], IS_MAC)}. Change`}
                        onClick={() => { setRecording(isRecording ? null : shortcut.action); setProblem(null); }}
                      >
                        {isRecording ? "Press the new keys…" : prettyCombo(bindings[shortcut.action], IS_MAC)}
                      </button>
                      {FIXED_SHORTCUTS.filter((fixed) => fixed.alsoFor === shortcut.action).map((fixed) => (
                        <React.Fragment key={fixed.combo}>
                          <span className="cd-shortcuts-or">or</span>
                          <kbd className="cd-shortcuts-key" data-fixed>{prettyCombo(fixed.combo, IS_MAC)}</kbd>
                        </React.Fragment>
                      ))}
                      {changed && (
                        <button type="button" className="cd-shortcuts-reset" onClick={() => resetBinding(shortcut.action)}
                          aria-label={`Reset ${shortcut.label} to ${prettyCombo(DEFAULT_BINDINGS[shortcut.action], IS_MAC)}`}>
                          Reset
                        </button>
                      )}
                    </span>
                  </li>
                );
              })}
              {FIXED_SHORTCUTS.filter((s) => s.group === group && !s.alsoFor).map((shortcut) => (
                <li key={shortcut.combo + shortcut.label}>
                  <span>{shortcut.label}</span>
                  <span className="cd-shortcuts-keys"><kbd className="cd-shortcuts-key" data-fixed>{prettyCombo(shortcut.combo, IS_MAC)}</kbd></span>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {problem && <p className="cd-shortcuts-problem" role="alert">{problem}</p>}
        <p className="cd-shortcuts-hint">Select a key to change it, then press the new keys. Esc cancels. Greyed keys only work in one place and cannot be changed.</p>
        <div className="cd-dialog-actions">
          <Button variant="secondary" disabled={Object.keys(overrides).length === 0} onClick={resetAll}>Reset all</Button>
          <Button variant="primary" onClick={close}>Done</Button>
        </div>
      </ModalDialog>
    </>
  );
}
