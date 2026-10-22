// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LegacyExportConfirmation } from "./LegacyExportConfirmation";

describe("LegacyExportConfirmation", () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.setAttribute("open", "");
    };
    HTMLDialogElement.prototype.close = function close() {
      this.removeAttribute("open");
    };
  });

  it("names only the affected characters and requires explicit confirmation", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <LegacyExportConfirmation
        isOpen
        characters={["ඖ", "෴"]}
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );

    expect(screen.getByRole("dialog")).toHaveTextContent("ඖ ෴");
    expect(screen.getByRole("dialog")).toHaveTextContent("Unicode font");
    fireEvent.click(screen.getByRole("button", { name: "Export with Unicode fallback" }));
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(onCancel).not.toHaveBeenCalled();
  });
});
