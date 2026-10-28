// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, describe, it, expect } from "vitest";
import { AccountMenu } from "./AccountMenu";
afterEach(cleanup);
describe("shared account menu", () => {
  it("preserves email/theme/sign-out and Escape focus restoration", () => {
    render(<AccountMenu userEmail="staff@example.test" />);
    const opener = screen.getByRole("button", { name: "Account menu" });
    fireEvent.click(opener);
    expect(screen.getByText("staff@example.test")).toBeVisible();
    expect(
      screen.getByRole("radiogroup", { name: "Interface theme selection" }),
    ).toBeVisible();
    expect(screen.getByRole("menuitem", { name: "Sign out" })).toBeVisible();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(opener).toHaveFocus();
    expect(screen.queryByRole("menu")).toBeNull();
  });
  it("cycles existing menu controls with arrow keys", () => {
    render(<AccountMenu />);
    fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
    fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowUp" });
    expect(screen.getByRole("menuitem", { name: "Sign out" })).toHaveFocus();
  });
});
