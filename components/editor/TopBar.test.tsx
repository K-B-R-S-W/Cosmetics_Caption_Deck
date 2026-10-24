// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TopBar } from "./TopBar";

afterEach(cleanup);

describe("TopBar history controls", () => {
  it("enables and disables undo and redo from history state", () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const { rerender } = render(
      <TopBar
        projectTitle="History test"
        canUndo={false}
        canRedo={false}
        onUndo={onUndo}
        onRedo={onRedo}
      />,
    );

    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Redo" })).toBeDisabled();

    rerender(
      <TopBar
        projectTitle="History test"
        canUndo
        canRedo
        onUndo={onUndo}
        onRedo={onRedo}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));

    expect(onUndo).toHaveBeenCalledOnce();
    expect(onRedo).toHaveBeenCalledOnce();
  });

  it("keeps account actions reachable and restores focus after Escape", () => {
    render(<TopBar projectTitle="Menu test" userEmail="ravindu@example.com" canExport />);
    const account = screen.getByRole("button", { name: "Account menu" });
    fireEvent.click(account);

    expect(screen.getByRole("menu", { name: "Account options" })).toBeVisible();
    expect(screen.getByText("ravindu@example.com")).toBeVisible();
    expect(screen.getByRole("radiogroup", { name: "Interface theme selection" })).toBeVisible();
    expect(screen.getByRole("menuitem", { name: "Sign out" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Export MP4" })).toBeVisible();

    fireEvent.keyDown(screen.getByRole("menu", { name: "Account options" }), {
      key: "Escape",
    });
    expect(screen.queryByRole("menu", { name: "Account options" })).not.toBeInTheDocument();
    expect(account).toHaveFocus();
  });
});
