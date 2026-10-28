// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import { ReplaceTranscriptionNotice } from "./ReplaceTranscriptionNotice";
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
it("is non-modal until clicked; cancel restores focus and confirmation replaces exactly once", () => {
  const replace = vi.fn(),
    dismiss = vi.fn();
  render(<ReplaceTranscriptionNotice replace={replace} dismiss={dismiss} />);
  expect(screen.queryByRole("dialog")).toBeNull();
  const button = screen.getByRole("button", {
    name: "Replace captions with transcription",
  });
  fireEvent.click(button);
  expect(
    screen.getByRole("button", { name: "Cancel" }).parentElement,
  ).toHaveClass("cd-dialog-actions");
  expect(screen.getByRole("dialog")).toHaveTextContent(
    "This replaces the current captions. You can undo this.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(button).toHaveFocus();
  expect(replace).not.toHaveBeenCalled();
  fireEvent.click(button);
  fireEvent.click(
    screen.getByRole("button", { name: "Replace captions" }),
  );
  expect(replace).toHaveBeenCalledOnce();
  expect(dismiss).toHaveBeenCalledOnce();
});
it("can dismiss without replacing captions", () => {
  const replace = vi.fn(),
    dismiss = vi.fn();
  render(<ReplaceTranscriptionNotice replace={replace} dismiss={dismiss} />);
  fireEvent.click(
    screen.getByRole("button", { name: "Dismiss transcription notice" }),
  );
  expect(dismiss).toHaveBeenCalledOnce();
  expect(replace).not.toHaveBeenCalled();
});
