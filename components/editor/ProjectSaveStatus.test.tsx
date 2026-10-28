// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ProjectSaveStatus } from "./ProjectSaveStatus";
import type { SaveState } from "@/lib/projects/projectSaveCoordinator";
Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
  configurable: true,
  value() {
    this.open = true;
  },
});
Object.defineProperty(HTMLDialogElement.prototype, "close", {
  configurable: true,
  value() {
    this.open = false;
  },
});
afterEach(cleanup);
it.each<[SaveState["status"], string]>([
  ["saved", "Saved"],
  ["saving", "Saving…"],
  ["unsaved", "Unsaved changes"],
  ["offline", "Offline - will save when you reconnect"],
  ["failed", "Save failed"],
  ["signed-out", "Signed out - sign in again"],
  ["invalid-title", "Fix the project title to save"],
])("announces %s politely with visible text", (status, text) => {
  render(
    <ProjectSaveStatus
      state={{ status, unsaved: status !== "saved" }}
      retry={() => {}}
    />,
  );
  expect(screen.getByRole("status")).toHaveAttribute("aria-live", "polite");
  expect(screen.getByText(text)).toBeVisible();
});
it("Retry moves focus to the persistent status region before the state changes", () => {
  const retry = vi.fn();
  const { rerender } = render(
    <ProjectSaveStatus
      state={{ status: "failed", unsaved: true }}
      retry={retry}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(retry).toHaveBeenCalledTimes(1);
  rerender(
    <ProjectSaveStatus
      state={{ status: "saving", unsaved: true }}
      retry={retry}
    />,
  );
  expect(screen.getByRole("status")).toHaveFocus();
});
it("conflict reload requires confirmation, preserves Stay/Escape focus and reloads only after approval", () => {
  const reload = vi.fn();
  render(
    <ProjectSaveStatus
      state={{ status: "conflict", unsaved: true }}
      retry={() => {}}
      reload={reload}
    />,
  );
  expect(
    screen.getByText(
      "This project was changed elsewhere. Your recent edits are not saved.",
    ),
  ).toBeVisible();
  const button = screen.getByRole("button", { name: "Reload latest" });
  fireEvent.click(button);
  expect(screen.getByRole("dialog")).toHaveTextContent(
    "Your unsaved local edits will be discarded.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Stay" }));
  expect(button).toHaveFocus();
  expect(reload).not.toHaveBeenCalled();
  fireEvent.click(button);
  fireEvent(
    screen.getByRole("dialog"),
    new Event("cancel", { cancelable: true }),
  );
  expect(button).toHaveFocus();
  fireEvent.click(button);
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "Reload latest",
    }),
  );
  expect(reload).toHaveBeenCalledTimes(1);
});
