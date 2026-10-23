// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { LegacyCaptionInput } from "./LegacyCaptionInput";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function close() { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});

afterEach(cleanup);

describe("LegacyCaptionInput", () => {
  it("defaults to normal Unicode editing", () => {
    const onCommit = vi.fn();
    render(<LegacyCaptionInput value="අද" legacyMode={false} ariaLabel="Caption" onCommit={onCommit} />);
    fireEvent.change(screen.getByLabelText("Caption"), { target: { value: "අද අපි" } });
    expect(onCommit).toHaveBeenCalledWith("අද අපි");
    expect(screen.queryByText(/Source layout/)).not.toBeInTheDocument();
  });

  it("buffers FM keys, previews Unicode, backspaces and commits once", () => {
    const onCommit = vi.fn();
    render(<LegacyCaptionInput value="" legacyMode ariaLabel="Caption" onCommit={onCommit} />);
    const input = screen.getByLabelText("Caption");
    input.focus();
    fireEvent.keyDown(input, { key: "w" });
    fireEvent.keyDown(input, { key: "m" });
    fireEvent.keyDown(input, { key: "s" });
    fireEvent.keyDown(input, { key: "x" });
    fireEvent.keyDown(input, { key: "Backspace" });
    expect(screen.getByLabelText("Unicode preview")).toHaveTextContent("අපි");
    fireEvent.click(screen.getByRole("button", { name: "Commit Unicode" }));
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith("අපි");
  });

  it("commits a valid buffer on a delimiter and on a mode switch", async () => {
    const onCommit = vi.fn();
    const view = render(<LegacyCaptionInput value="" legacyMode ariaLabel="Caption" onCommit={onCommit} />);
    const input = screen.getByLabelText("Caption");
    fireEvent.keyDown(input, { key: "w" });
    fireEvent.keyDown(input, { key: "m" });
    fireEvent.keyDown(input, { key: "s" });
    fireEvent.keyDown(input, { key: " " });
    expect(onCommit).toHaveBeenCalledWith("අපි ");

    view.rerender(<LegacyCaptionInput value="අපි " legacyMode ariaLabel="Caption" onCommit={onCommit} />);
    fireEvent.keyDown(input, { key: "n" });
    view.rerender(<LegacyCaptionInput value="අපි " legacyMode={false} ariaLabel="Caption" onCommit={onCommit} />);
    await waitFor(() => expect(onCommit).toHaveBeenLastCalledWith("අපි බ"));
  });

  it("commits a valid transient buffer when focus leaves the input", () => {
    const onCommit = vi.fn();
    render(<LegacyCaptionInput value="" legacyMode ariaLabel="Caption" onCommit={onCommit} />);
    const input = screen.getByLabelText("Caption");
    fireEvent.keyDown(input, { key: "w" });
    fireEvent.keyDown(input, { key: "m" });
    fireEvent.keyDown(input, { key: "s" });
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenCalledOnce();
    expect(onCommit).toHaveBeenCalledWith("අපි");
  });

  it("keeps an unknown buffer visible and prevents commit", () => {
    const onCommit = vi.fn();
    render(<LegacyCaptionInput value="" legacyMode ariaLabel="Caption" onCommit={onCommit} />);
    fireEvent.keyDown(screen.getByLabelText("Caption"), { key: "@" });
    fireEvent.click(screen.getByRole("button", { name: "Commit Unicode" }));
    expect(onCommit).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("not recognized");
  });

  it("requires explicit paste confirmation and supports toggling a false-English guess", () => {
    const onCommit = vi.fn();
    render(<LegacyCaptionInput value="" legacyMode={false} ariaLabel="Caption" onCommit={onCommit} />);
    fireEvent.paste(screen.getByLabelText("Caption"), {
      clipboardData: { getData: (type: string) => type === "text/plain" ? "Pkao" : "" },
    });
    expect(screen.getByRole("dialog", { name: "Preview pasted text" })).toBeInTheDocument();
    const token = screen.getByRole("button", { name: "Pkao: English" });
    expect(token).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(token);
    expect(screen.getByRole("button", { name: "Pkao: FM" })).toHaveAttribute("aria-pressed", "true");
    expect(onCommit).not.toHaveBeenCalled();
  });
});
