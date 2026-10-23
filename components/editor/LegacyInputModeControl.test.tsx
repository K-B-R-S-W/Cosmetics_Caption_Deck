// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LegacyInputModeControl } from "./LegacyInputModeControl";

afterEach(cleanup);

describe("LegacyInputModeControl", () => {
  it("starts in Unicode / English and exposes the selected source layout accessibly", () => {
    render(<LegacyInputModeControl enabled={false} onChange={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Unicode / English" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /Legacy FM/ })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("group", { name: "Caption typing mode" })).toHaveTextContent("Source layout");
  });

  it("is keyboard operable and supports Alt+Shift+F", () => {
    const onChange = vi.fn();
    render(<LegacyInputModeControl enabled={false} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: /Legacy FM/ }));
    expect(onChange).toHaveBeenCalledWith(true);
    fireEvent.keyDown(window, { code: "KeyF", key: "F", altKey: true, shiftKey: true });
    expect(onChange).toHaveBeenLastCalledWith(true);
  });
});
