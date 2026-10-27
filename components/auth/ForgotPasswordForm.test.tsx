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
import { requestPasswordResetAction } from "@/app/auth/passwordActions";
import { RESET_PASSWORD_COPY as copy } from "@/lib/auth/passwordState";
import { ForgotPasswordForm } from "./ForgotPasswordForm";
vi.mock("@/app/auth/passwordActions", () => ({
  requestPasswordResetAction: vi.fn(),
}));
beforeEach(() => {
  vi.mocked(requestPasswordResetAction).mockResolvedValue({
    status: "accepted",
    cooldownSeconds: 60,
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});
function fill(email = "staff@captiondeck.test") {
  fireEvent.change(screen.getByLabelText(copy.emailLabel), {
    target: { value: email },
  });
}
describe("reset request form", () => {
  it("focuses validation summary and associates field errors", async () => {
    render(<ForgotPasswordForm />);
    fireEvent.click(screen.getByRole("button", { name: copy.submit }));
    expect(screen.getByRole("alert")).toHaveFocus();
    const field = screen.getByLabelText(copy.emailLabel);
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(
      document.getElementById(field.getAttribute("aria-describedby")!),
    ).toHaveTextContent(copy.emailRequired);
    fireEvent.click(screen.getByRole("link", { name: copy.emailRequired }));
    expect(field).toHaveFocus();
    expect(requestPasswordResetAction).not.toHaveBeenCalled();
  });
  it.each([
    "staff@captiondeck.test",
    "unknown@captiondeck.test",
    "rate-limited@captiondeck.test",
    "network-error@captiondeck.test",
  ])("shows identical accepted copy for %s", async (email) => {
    render(<ForgotPasswordForm />);
    expect(screen.getByText(copy.description)).toBeVisible();
    expect(screen.getByRole("button", { name: copy.submit })).toHaveClass(
      "cd-btn-primary",
    );
    expect(screen.getByRole("link", { name: copy.back })).toHaveClass(
      "cd-btn",
      "cd-btn-ghost",
      "cd-btn-md",
    );
    fill(email);
    fireEvent.click(screen.getByRole("button", { name: copy.submit }));
    expect(await screen.findByText(copy.accepted)).toBeVisible();
    expect(screen.queryByText(copy.description)).toBeNull();
    expect(screen.getByRole("button", { name: copy.resend })).toHaveClass(
      "cd-btn-secondary",
    );
    expect(screen.getByRole("button", { name: copy.resend })).toBeDisabled();
    expect(requestPasswordResetAction).toHaveBeenCalledWith(email);
  });
  it("blocks duplicate submission while pending", async () => {
    let resolve!: (value: { status: "accepted"; cooldownSeconds: 60 }) => void;
    vi.mocked(requestPasswordResetAction).mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    render(<ForgotPasswordForm />);
    fill();
    const form = screen.getByRole("form");
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(form).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("status")).toHaveTextContent(copy.loading);
    expect(requestPasswordResetAction).toHaveBeenCalledTimes(1);
    await act(async () => resolve({ status: "accepted", cooldownSeconds: 60 }));
  });
  it("enables resend only when the uniform local countdown ends", async () => {
    vi.useFakeTimers();
    render(<ForgotPasswordForm />);
    fill();
    await act(async () => fireEvent.submit(screen.getByRole("form")));
    expect(screen.getByRole("button", { name: copy.resend })).toBeDisabled();
    await act(async () => vi.advanceTimersByTime(60000));
    expect(screen.getByRole("button", { name: copy.resend })).toBeEnabled();
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: copy.resend })),
    );
    expect(requestPasswordResetAction).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: copy.resend })).toBeDisabled();
  });
  it("shows a safe focused failure for a rejected action", async () => {
    vi.mocked(requestPasswordResetAction).mockImplementation(async () => {
      throw new Error("private");
    });
    render(<ForgotPasswordForm />);
    fill();
    await act(async () => {
      fireEvent.submit(screen.getByRole("form"));
    });
    await waitFor(() => expect(screen.getByRole("alert")).toHaveFocus());
    expect(screen.getByRole("alert")).toHaveTextContent(copy.failure);
    expect(screen.queryByText("private")).toBeNull();
    expect(screen.getByRole("button", { name: copy.retry })).toHaveClass(
      "cd-btn-primary",
    );
  });
  it("uses unique field/error IDs across forms", () => {
    render(
      <>
        <ForgotPasswordForm />
        <ForgotPasswordForm />
      </>,
    );
    screen.getAllByRole("form").forEach((form) => fireEvent.submit(form));
    const ids = Array.from(document.querySelectorAll("[id]")).map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
