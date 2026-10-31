// @vitest-environment jsdom

import { describe, expect, it } from "vitest";

import {
  hasOpenEditorOverlay,
  shouldHandleSelectedCueDelete,
} from "./deleteShortcut";

function event(overrides: Partial<Parameters<typeof shouldHandleSelectedCueDelete>[0]> = {}) {
  return {
    key: "Delete",
    defaultPrevented: false,
    repeat: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    target: document.body,
    ...overrides,
  };
}

const ready = {
  selectedCueId: "cue-1",
  rangeActive: false,
  deletionBlocked: false,
  overlayOpen: false,
};

describe("shouldHandleSelectedCueDelete", () => {
  it("accepts only an unmodified, first Delete keypress for a selection", () => {
    expect(shouldHandleSelectedCueDelete(event(), ready)).toBe(true);
    expect(shouldHandleSelectedCueDelete(event({ key: "Backspace" }), ready)).toBe(false);
    expect(shouldHandleSelectedCueDelete(event({ defaultPrevented: true }), ready)).toBe(false);
    expect(shouldHandleSelectedCueDelete(event({ repeat: true }), ready)).toBe(false);
  });

  it.each(["ctrlKey", "metaKey", "altKey", "shiftKey"] as const)(
    "ignores the %s modifier",
    (modifier) => {
      expect(shouldHandleSelectedCueDelete(event({ [modifier]: true }), ready)).toBe(false);
    },
  );

  it.each(["INPUT", "TEXTAREA", "SELECT"])("ignores %s targets", (tagName) => {
    const target = document.createElement(tagName);
    expect(shouldHandleSelectedCueDelete(event({ target }), ready)).toBe(false);
  });

  it("ignores inherited contentEditable targets", () => {
    const editor = document.createElement("div");
    editor.contentEditable = "true";
    const target = document.createElement("span");
    editor.append(target);
    document.body.append(editor);
    expect(shouldHandleSelectedCueDelete(event({ target }), ready)).toBe(false);
    editor.remove();
  });

  it("ignores no selection, a range, blocked editing, and open overlays", () => {
    expect(shouldHandleSelectedCueDelete(event(), { ...ready, selectedCueId: null })).toBe(false);
    expect(shouldHandleSelectedCueDelete(event(), { ...ready, rangeActive: true })).toBe(false);
    expect(shouldHandleSelectedCueDelete(event(), { ...ready, deletionBlocked: true })).toBe(false);
    expect(shouldHandleSelectedCueDelete(event(), { ...ready, overlayOpen: true })).toBe(false);
  });
});

describe("hasOpenEditorOverlay", () => {
  it("detects open dialogs, rendered menus, expanded popup triggers, and listboxes", () => {
    document.body.innerHTML = '<dialog open></dialog>';
    expect(hasOpenEditorOverlay(document)).toBe(true);
    document.body.innerHTML = '<div role="menu"></div>';
    expect(hasOpenEditorOverlay(document)).toBe(true);
    document.body.innerHTML = '<button aria-haspopup="menu" aria-expanded="true"></button>';
    expect(hasOpenEditorOverlay(document)).toBe(true);
    document.body.innerHTML = '<div role="listbox"></div>';
    expect(hasOpenEditorOverlay(document)).toBe(true);
  });

  it("ignores a menu inside closed details", () => {
    document.body.innerHTML = '<details><div role="menu"></div></details>';
    expect(hasOpenEditorOverlay(document)).toBe(false);
  });
});
