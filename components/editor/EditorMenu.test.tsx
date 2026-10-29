// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { EditorMenu } from "./EditorMenu";
afterEach(cleanup);
it("opens from the keyboard, cycles focus, closes on Escape and returns focus", () => {
  render(
    <EditorMenu label="Timing tools">
      <button role="menuitem">First</button>
      <button role="menuitem">Last</button>
    </EditorMenu>,
  );
  const trigger = screen.getByRole("button", { name: "Timing tools" });
  trigger.focus();
  fireEvent.keyDown(trigger, { key: "ArrowDown" });
  expect(screen.getByRole("menuitem", { name: "First" })).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
  expect(screen.getByRole("menuitem", { name: "Last" })).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(trigger).toHaveFocus();
  expect(
    screen.getByRole("menu", { hidden: true }).closest("details"),
  ).not.toHaveAttribute("open");
});
it("dispatches an action once, closes and restores its trigger", () => {
  const action = vi.fn();
  render(
    <EditorMenu label="Tools">
      <button role="menuitem" onClick={action}>
        Act
      </button>
    </EditorMenu>,
  );
  const trigger = screen.getByRole("button", { name: "Tools" });
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole("menuitem"));
  expect(action).toHaveBeenCalledOnce();
  expect(trigger).toHaveFocus();
  expect(
    screen.getByRole("menu", { hidden: true }).closest("details"),
  ).not.toHaveAttribute("open");
});
it("closes when a pointer goes outside without stealing focus", () => {
  render(
    <>
      <EditorMenu label="Tools">
        <button role="menuitem">Act</button>
      </EditorMenu>
      <button>Outside</button>
    </>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Tools" }));
  const outside = screen.getByRole("button", { name: "Outside" });
  outside.focus();
  fireEvent.pointerDown(outside);
  expect(
    screen.getByRole("menu", { hidden: true }).closest("details"),
  ).not.toHaveAttribute("open");
  expect(outside).toHaveFocus();
});
