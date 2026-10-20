// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WordGroupingControl } from "./WordGroupingControl";

afterEach(() => {
  document.body.replaceChildren();
});

describe("WordGroupingControl", () => {
  it("exposes all grouping modes as one accessible radio group", () => {
    render(<WordGroupingControl value="auto" onChange={vi.fn()} />);
    expect(screen.getByRole("radiogroup", { name: "Word grouping" })).toBeInTheDocument();
    expect(screen.getAllByRole("radio").map((radio) => radio.getAttribute("value")))
      .toEqual(["auto", "2", "3", "4", "5"]);
    expect(screen.getByRole("radio", { name: "Auto" })).toBeChecked();
    expect(screen.getByText(/Undo restores it/)).toBeInTheDocument();
  });

  it("maps a keyboard-operable native radio choice to the numeric mode", () => {
    const onChange = vi.fn();
    render(<WordGroupingControl value={null} onChange={onChange} />);
    const three = screen.getByRole("radio", { name: "3" });
    three.focus();
    fireEvent.click(three);
    expect(three).toHaveFocus();
    expect(onChange).toHaveBeenCalledWith(3);
  });

  it("disables every mode while no captions are available", () => {
    render(<WordGroupingControl value={null} disabled onChange={vi.fn()} />);
    expect(screen.getAllByRole("radio").every((radio) => radio.hasAttribute("disabled")))
      .toBe(true);
  });
});
