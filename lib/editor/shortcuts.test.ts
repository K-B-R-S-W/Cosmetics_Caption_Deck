import { describe, expect, it } from "vitest";
import {
  DEFAULT_BINDINGS, checkBinding, comboFromEvent, loadOverrides, matchShortcut, prettyCombo, resolveBindings, sanitizeOverrides,
} from "./shortcuts";

const key = (init: Partial<KeyboardEvent> & { key: string; code?: string }) =>
  ({ ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, code: "", ...init }) as KeyboardEvent;

describe("shortcut combos", () => {
  it("names a key press the same way on any layout", () => {
    expect(comboFromEvent(key({ key: "z", code: "KeyZ", ctrlKey: true }))).toBe("Mod+Z");
    expect(comboFromEvent(key({ key: "Z", code: "KeyZ", metaKey: true, shiftKey: true }))).toBe("Mod+Shift+Z");
    expect(comboFromEvent(key({ key: "F", code: "KeyF", altKey: true, shiftKey: true }))).toBe("Alt+Shift+F");
    expect(comboFromEvent(key({ key: " ", code: "Space" }))).toBe("Space");
    expect(comboFromEvent(key({ key: "?", code: "Slash", shiftKey: true }))).toBe("Shift+?");
    expect(comboFromEvent(key({ key: "Delete", code: "Delete" }))).toBe("Delete");
  });
  it("ignores a modifier pressed alone", () => {
    expect(comboFromEvent(key({ key: "Shift", code: "ShiftLeft", shiftKey: true }))).toBeNull();
  });
  it("finds the action for a key press", () => {
    expect(matchShortcut(DEFAULT_BINDINGS, key({ key: "c", code: "KeyC", ctrlKey: true }))).toBe("copyCaptions");
    expect(matchShortcut(DEFAULT_BINDINGS, key({ key: "q", code: "KeyQ" }))).toBeNull();
  });
});

describe("changing a shortcut", () => {
  it("refuses a clash and says what it clashes with", () => {
    const check = checkBinding(DEFAULT_BINDINGS, "undo", "Mod+C");
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.reason).toContain("Copy selected captions");
  });
  it("allows keeping an action's own key", () => {
    expect(checkBinding(DEFAULT_BINDINGS, "undo", "Mod+Z").ok).toBe(true);
  });
  it("refuses keys the editor owns and bare letters that would break typing", () => {
    expect(checkBinding(DEFAULT_BINDINGS, "undo", "Delete").ok).toBe(false);
    expect(checkBinding(DEFAULT_BINDINGS, "undo", "Mod+Y").ok).toBe(false);
    expect(checkBinding(DEFAULT_BINDINGS, "undo", "Q").ok).toBe(false);
    expect(checkBinding(DEFAULT_BINDINGS, "undo", "Shift+Q").ok).toBe(false);
    expect(checkBinding(DEFAULT_BINDINGS, "undo", "Alt+Q").ok).toBe(true);
    expect(checkBinding(DEFAULT_BINDINGS, "playPause", "F8").ok).toBe(true);
  });
  it("applies overrides on top of the defaults", () => {
    const bindings = resolveBindings({ undo: "Alt+U" });
    expect(bindings.undo).toBe("Alt+U");
    expect(bindings.redo).toBe(DEFAULT_BINDINGS.redo);
  });
});

describe("stored shortcuts", () => {
  it("drops anything invalid, clashing, unknown or unchanged", () => {
    expect(sanitizeOverrides({ undo: "Mod+C", redo: "Alt+R", bogus: "Alt+B", playPause: "Space", copyCaptions: 4 })).toEqual({ redo: "Alt+R" });
  });
  it("survives damaged storage", () => {
    expect(loadOverrides({ getItem: () => "{not json" })).toEqual({});
    expect(loadOverrides({ getItem: () => "[1,2]" })).toEqual({});
    expect(loadOverrides(null)).toEqual({});
    expect(loadOverrides({ getItem: () => JSON.stringify({ redo: "Alt+R" }) })).toEqual({ redo: "Alt+R" });
  });
  it("writes Mod as Cmd on a Mac", () => {
    expect(prettyCombo("Mod+Shift+Z")).toBe("Ctrl+Shift+Z");
    expect(prettyCombo("Mod+Shift+Z", true)).toBe("Cmd+Shift+Z");
    expect(prettyCombo("ArrowLeft / ArrowRight")).toBe("← / →");
    expect(prettyCombo("Alt+ArrowLeft / ArrowRight")).toBe("Alt+← / →");
  });
});
