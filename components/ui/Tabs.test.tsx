// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import React, { useState } from "react";
import { Tabs } from "./Tabs";

afterEach(cleanup);

const items = [
  { id: "captions", label: "Captions" },
  { id: "styles", label: "Styles" },
  { id: "position", label: "Position" },
];

function Harness() {
  const [activeId, setActiveId] = useState("captions");
  return (
    <Tabs items={items} activeId={activeId} onChange={setActiveId}>
      {({ activeItem, panelId, labelledBy }) => (
        <div id={panelId} role="tabpanel" aria-labelledby={labelledBy}>
          {activeItem.label} panel
        </div>
      )}
    </Tabs>
  );
}

describe("Tabs", () => {
  it("uses unique tab and panel IDs across instances", () => {
    render(
      <>
        <Harness />
        <Harness />
      </>,
    );
    const ids = Array.from(document.querySelectorAll<HTMLElement>("[id]")).map(
      (element) => element.id,
    );
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("moves focus and selection with arrows, Home, and End", () => {
    render(<Harness />);
    const captions = screen.getByRole("tab", { name: "Captions" });
    captions.focus();

    fireEvent.keyDown(captions, { key: "ArrowRight" });
    const styles = screen.getByRole("tab", { name: "Styles" });
    expect(styles).toHaveFocus();
    expect(styles).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Styles panel");

    fireEvent.keyDown(styles, { key: "End" });
    const position = screen.getByRole("tab", { name: "Position" });
    expect(position).toHaveFocus();
    expect(position).toHaveAttribute("tabindex", "0");

    fireEvent.keyDown(position, { key: "Home" });
    expect(captions).toHaveFocus();

    fireEvent.keyDown(captions, { key: "ArrowLeft" });
    expect(position).toHaveFocus();
  });

  it("connects each tab to its generated panel", () => {
    render(<Harness />);
    const tab = screen.getByRole("tab", { name: "Captions" });
    const panel = screen.getByRole("tabpanel");
    expect(tab).toHaveAttribute("aria-controls", panel.id);
    expect(panel).toHaveAttribute("aria-labelledby", tab.id);
  });
});
