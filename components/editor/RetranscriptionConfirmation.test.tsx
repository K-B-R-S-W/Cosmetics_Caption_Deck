// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { RetranscriptionConfirmation } from "./RetranscriptionConfirmation";

describe("RetranscriptionConfirmation", () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.setAttribute("open", "");
    };
    HTMLDialogElement.prototype.close = function close() {
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    };
  });

  it("stays closed when no confirmation is needed", () => {
    render(<RetranscriptionConfirmation isOpen={false} manualCaptionCount={0}
      onCancel={vi.fn()} onReplace={vi.fn()} />);
    expect(screen.getByRole("dialog", { hidden: true })).not.toHaveAttribute("open");
  });

  it("reports the count and supports explicit Cancel and Replace", () => {
    const onCancel = vi.fn();
    const onReplace = vi.fn();
    render(<RetranscriptionConfirmation isOpen manualCaptionCount={2}
      onCancel={onCancel} onReplace={onReplace} />);
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "2 captions have hand-edited word timing. Re-transcribing replaces it.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Replace" }));
    expect(onReplace).toHaveBeenCalledOnce();
  });

  it("traps keyboard focus and restores it after Escape cancellation", async () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const onCancel = vi.fn();
    const { rerender } = render(<RetranscriptionConfirmation isOpen manualCaptionCount={1}
      onCancel={onCancel} onReplace={vi.fn()} />);
    await Promise.resolve();
    expect(screen.getByRole("button", { name: "Close dialog" })).toHaveFocus();
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    expect(onCancel).toHaveBeenCalledOnce();
    rerender(<RetranscriptionConfirmation isOpen={false} manualCaptionCount={1}
      onCancel={onCancel} onReplace={vi.fn()} />);
    expect(opener).toHaveFocus();
    opener.remove();
  });
});
