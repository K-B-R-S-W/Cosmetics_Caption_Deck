// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { AccountMenu } from "./AccountMenu";
import styles from "./ProviderKeySettings.module.css";
beforeEach(() => { vi.stubGlobal("fetch", vi.fn(async () => Response.json({ enabled: false }))); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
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
    const theme = screen.getByRole("radiogroup", { name: "Interface theme selection" });
    fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowDown" });
    expect(within(theme).getAllByRole("radio")[0]).toHaveFocus();
    expect(screen.queryByRole("menuitem", { name: /^Gemini API key/ })).toBeNull();
    expect(screen.getByText("Signed-in account").compareDocumentPosition(theme) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(theme.compareDocumentPosition(screen.getByRole("menuitem", { name: "Sign out" })) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  });
});

it("forwards the optional signOutAction to the existing button", () => {
  const action = vi.fn(async () => "cancelled" as const);
  render(<AccountMenu signOutAction={action} />);
  fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
  expect(action).toHaveBeenCalledOnce();
});

it("shows the enabled account header, truncates a long email, and orders the key row before Theme", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ enabled: true, hasKey: false, last4: null, status: null, updatedAt: null })));
  const email = `${"very.long.account.".repeat(12)}@example.test`;
  render(<AccountMenu userEmail={email} />); const opener = screen.getByRole("button", { name: "Account menu" }); fireEvent.click(opener);
  const row = await screen.findByRole("menuitem", { name: /^Gemini API key/ });
  const text = screen.getByText(email); expect(text).toHaveClass(styles.email); expect(text.parentElement).toHaveClass(styles.identity);
  expect(text.parentElement?.previousElementSibling).toHaveTextContent("VL"); expect(screen.getByText("Your account")).toBeVisible();
  const theme = screen.getByRole("radiogroup", { name: "Interface theme selection" });
  expect(row.compareDocumentPosition(theme) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  row.focus(); fireEvent.keyDown(row, { key: "ArrowDown" }); expect(within(theme).getAllByRole("radio")[0]).toHaveFocus();
  fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowUp" }); expect(row).toHaveFocus();
  const signOut = screen.getByRole("menuitem", { name: "Sign out" });
  fireEvent.keyDown(row, { key: "ArrowUp" }); expect(signOut).toHaveFocus();
  fireEvent.keyDown(signOut, { key: "ArrowDown" }); expect(row).toHaveFocus();
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" }); expect(opener).toHaveFocus(); expect(screen.queryByRole("menu")).toBeNull();
});

it("retains the original header when the enabled status request fails", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Unavailable" }, { status: 500 })));
  render(<AccountMenu userEmail="staff@example.test" />); fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
  expect(await screen.findByText("staff@example.test")).toHaveClass("cd-account-email");
  expect(screen.queryByText("Your account")).toBeNull(); expect(screen.queryByRole("menuitem", { name: /^Gemini API key/ })).toBeNull();
});
