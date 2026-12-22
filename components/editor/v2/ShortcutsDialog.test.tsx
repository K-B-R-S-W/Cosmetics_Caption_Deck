// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { ShortcutsButton } from "./ShortcutsDialog";

beforeAll(() => {
  // jsdom has no <dialog> methods.
  HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) { this.removeAttribute("open"); };
});
afterEach(() => { cleanup(); localStorage.clear(); });

describe("keyboard shortcuts page", () => {
  it("opens from the button and lists the keys", () => {
    render(<ShortcutsButton />);
    fireEvent.click(screen.getByRole("button", { name: "Keyboard shortcuts" }));
    expect(screen.getByText("Play or pause")).toBeTruthy();
    expect(screen.getByText("Delete the selected caption")).toBeTruthy();
    // Redo is one row with both keys, and arrows read as arrows.
    expect(screen.getAllByText("Redo")).toHaveLength(1);
    expect(screen.getByText("Ctrl+Y")).toBeTruthy();
    expect(screen.queryByText(/Redo \(alternative\)/u)).toBeNull();
    expect(screen.getByText("← / →")).toBeTruthy();
  });
  it("opens with ? outside a text field, but not while typing", () => {
    render(<><input aria-label="field" /><ShortcutsButton /></>);
    fireEvent.keyDown(screen.getByLabelText("field"), { key: "?", code: "Slash", shiftKey: true });
    expect(document.querySelector("dialog[open]")).toBeNull();
    fireEvent.keyDown(window, { key: "?", code: "Slash", shiftKey: true });
    expect(document.querySelector("dialog[open]")).not.toBeNull();
  });
  it("changes a key, saves it, and resets it", () => {
    render(<ShortcutsButton />);
    fireEvent.click(screen.getByRole("button", { name: "Keyboard shortcuts" }));
    fireEvent.click(screen.getByRole("button", { name: /^Undo: Ctrl\+Z\. Change/ }));
    fireEvent.keyDown(window, { key: "u", code: "KeyU", altKey: true });
    expect(JSON.parse(localStorage.getItem("captiondeck:shortcuts")!)).toEqual({ undo: "Alt+U" });
    fireEvent.click(screen.getByRole("button", { name: /Reset Undo/ }));
    expect(localStorage.getItem("captiondeck:shortcuts")).toBeNull();
  });
  it("explains a clash and keeps the old key", () => {
    render(<ShortcutsButton />);
    fireEvent.click(screen.getByRole("button", { name: "Keyboard shortcuts" }));
    fireEvent.click(screen.getByRole("button", { name: /^Undo: Ctrl\+Z\. Change/ }));
    fireEvent.keyDown(window, { key: "c", code: "KeyC", ctrlKey: true });
    expect(screen.getByRole("alert").textContent).toContain("Copy selected captions");
    expect(localStorage.getItem("captiondeck:shortcuts")).toBeNull();
  });
});
