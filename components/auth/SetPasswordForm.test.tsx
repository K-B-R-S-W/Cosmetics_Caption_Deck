// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { updatePasswordAction } from "@/app/auth/passwordActions";
import { signOut } from "@/app/auth/actions";
import {
  SET_PASSWORD_COPY as copy,
  RESET_PASSWORD_COPY,
} from "@/lib/auth/passwordState";
import { SetPasswordForm } from "./SetPasswordForm";
vi.mock("@/app/auth/passwordActions", () => ({
  updatePasswordAction: vi.fn(),
}));
vi.mock("@/app/auth/actions", () => ({ signOut: vi.fn() }));
beforeEach(() => {
  vi.mocked(updatePasswordAction).mockResolvedValue({
    status: "success",
    redirectTo: "/projects",
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
function fill(password = "long passphrase", confirmation = password) {
  fireEvent.change(screen.getByLabelText(copy.newPasswordLabel), {
    target: { value: password },
  });
  fireEvent.change(screen.getByLabelText(copy.confirmationLabel), {
    target: { value: confirmation },
  });
}
describe("set password form", () => {
  it.each([
    ["", "", copy.passwordRequired],
    ["short", "short", copy.passwordTooShort],
    ["long passphrase", "different", copy.confirmationMismatch],
  ])(
    "validates fields and focuses summary",
    async (password, confirmation, message) => {
      render(<SetPasswordForm />);
      fill(password, confirmation);
      fireEvent.submit(screen.getByRole("form"));
      expect(screen.getByRole("alert")).toHaveFocus();
      expect(screen.getByRole("alert")).toHaveTextContent(message);
      expect(updatePasswordAction).not.toHaveBeenCalled();
      const field = screen.getByLabelText(
        message === copy.confirmationMismatch
          ? copy.confirmationLabel
          : copy.newPasswordLabel,
      );
      expect(field).toHaveAttribute("aria-invalid", "true");
      const descriptions = field
        .getAttribute("aria-describedby")!
        .split(" ")
        .map((id) => document.getElementById(id)?.textContent)
        .join(" ");
      expect(descriptions).toContain(message);
      fireEvent.click(screen.getByRole("link", { name: message }));
      expect(field).toHaveFocus();
    },
  );
  it.each([
    ["weak-password", copy.weakPassword],
    ["same-password", copy.samePassword],
    ["expired", copy.expired],
    ["failure", copy.failure],
  ] as const)("announces safe %s error", async (status, message) => {
    vi.mocked(updatePasswordAction).mockResolvedValue({ status });
    render(<SetPasswordForm />);
    expect(screen.getByRole("button", { name: copy.submit })).toHaveClass(
      "cd-btn-primary",
    );
    expect(
      screen.getByRole("button", { name: RESET_PASSWORD_COPY.back }),
    ).toHaveClass("cd-btn-ghost");
    fill();
    fireEvent.submit(screen.getByRole("form"));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(message),
    );
    await waitFor(() => expect(screen.getByRole("alert")).toHaveFocus());
    if (status === "failure")
      expect(
        screen.getByRole("button", { name: RESET_PASSWORD_COPY.retry }),
      ).toHaveClass("cd-btn-primary");
    if (status === "expired") {
      expect(screen.getByRole("link", { name: copy.requestLink })).toHaveClass(
        "cd-btn",
        "cd-btn-primary",
        "cd-btn-md",
      );
      expect(
        screen.getByRole("link", { name: copy.requestLink }),
      ).toHaveAttribute("href", "/forgot-password");
    }
  });
  it("maps thrown errors to fixed failure copy", async () => {
    vi.mocked(updatePasswordAction).mockImplementation(async () => {
      throw new Error("private");
    });
    render(<SetPasswordForm />);
    fill();
    await act(async () => {
      fireEvent.submit(screen.getByRole("form"));
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(copy.failure);
    expect(screen.queryByText("private")).toBeNull();
  });
  it("prevents duplicate submissions and marks pending", async () => {
    let resolve!: (value: { status: "failure" }) => void;
    vi.mocked(updatePasswordAction).mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    render(<SetPasswordForm />);
    fill();
    const form = screen.getByRole("form");
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(form).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("status")).toHaveTextContent(copy.loading);
    expect(updatePasswordAction).toHaveBeenCalledTimes(1);
    await act(async () => resolve({ status: "failure" }));
  });
  it("clears/unmounts both secret fields on success and uses full navigation", async () => {
    render(<SetPasswordForm />);
    fill();
    const original = screen.getByLabelText(copy.newPasswordLabel);
    fireEvent.submit(screen.getByRole("form"));
    expect(await screen.findByText(copy.successTitle)).toBeVisible();
    await waitFor(() =>
      expect(screen.queryByLabelText(copy.newPasswordLabel)).toBeNull(),
    );
    expect(original).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: copy.continue })).toHaveClass(
      "cd-btn",
      "cd-btn-primary",
      "cd-btn-md",
    );
    expect(screen.queryByLabelText(copy.confirmationLabel)).toBeNull();
    expect(screen.getByRole("link", { name: copy.continue })).toHaveAttribute(
      "href",
      "/projects",
    );
  });
  it("toggles both password fields with aria-pressed", () => {
    render(<SetPasswordForm />);
    for (const label of ["new password", "confirm password"]) {
      const button = screen.getByRole("button", { name: `Show ${label}` });
      fireEvent.click(button);
      expect(button).toHaveAttribute("aria-pressed", "true");
      expect(button).toHaveAccessibleName(`Hide ${label}`);
      fireEvent.click(button);
      expect(button).toHaveAttribute("aria-pressed", "false");
    }
  });
  it("keeps IDs unique across forms", () => {
    render(
      <>
        <SetPasswordForm />
        <SetPasswordForm />
      </>,
    );
    screen.getAllByRole("form").forEach((form) => fireEvent.submit(form));
    const ids = Array.from(document.querySelectorAll("[id]")).map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("Back to sign in invokes signOut and shows the existing safe retry pattern", async () => {
    vi.mocked(signOut).mockRejectedValue(new Error("SIGN_OUT_FAILED"));
    render(<SetPasswordForm />);
    fireEvent.click(
      screen.getByRole("button", { name: RESET_PASSWORD_COPY.back }),
    );
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Sign-out could not be completed. Try again.",
    );
    expect(
      screen.getByRole("button", { name: RESET_PASSWORD_COPY.back }),
    ).toBeEnabled();
  });
});
