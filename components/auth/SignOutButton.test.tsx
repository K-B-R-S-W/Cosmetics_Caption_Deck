// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SignOutButton } from "./SignOutButton";

afterEach(cleanup);

describe("SignOutButton", () => {
  it("blocks duplicate requests while signing out", async () => {
    let resolve!: () => void;
    const action = vi.fn(() => new Promise<void>((done) => (resolve = done)));
    render(<SignOutButton action={action} />);

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    const pending = screen.getByRole("button", { name: "Signing out…" });
    expect(pending).toBeDisabled();
    fireEvent.click(pending);
    expect(action).toHaveBeenCalledTimes(1);
    resolve();
  });

  it("shows generic retry copy when sign-out fails", async () => {
    render(
      <SignOutButton
        action={async () => {
          throw new Error("private");
        }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(screen.getByRole("status")).toBeVisible());
    expect(document.body).not.toHaveTextContent("private");
  });
});

it("cancelled resets pending with no error and permits another attempt", async () => {
  const action = vi.fn(async () => "cancelled" as const);
  render(<SignOutButton action={action} />);
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled(),
  );
  expect(screen.queryByRole("status")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await waitFor(() => expect(action).toHaveBeenCalledTimes(2));
});
