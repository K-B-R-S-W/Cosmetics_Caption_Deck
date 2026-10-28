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
import type { LoginFailureState } from "@/lib/auth/loginState";
import { LoginForm } from "./LoginForm";

const replace = vi.fn();
const refresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function fields() {
  return {
    email: screen.getByLabelText("Email address") as HTMLInputElement,
    password: screen.getByLabelText("Password") as HTMLInputElement,
    submit: screen.getByRole("button", { name: "Sign In" }),
  };
}

function enterValidCredentials() {
  const controls = fields();
  fireEvent.change(controls.email, {
    target: { value: "editor@cosmetics.lk" },
  });
  fireEvent.change(controls.password, { target: { value: "secret" } });
  return controls;
}

describe("LoginForm", () => {
  it("renders the idle state without an error summary", () => {
    render(<LoginForm />);
    expect(document.querySelector(".cd-login-error-summary")).toBeNull();
    expect(fields().submit).toBeEnabled();
  });

  it("keeps field and error IDs unique across multiple forms", () => {
    render(
      <>
        <LoginForm />
        <LoginForm />
      </>,
    );

    for (const button of screen.getAllByRole("button", { name: "Sign In" })) {
      fireEvent.click(button);
    }

    const ids = Array.from(document.querySelectorAll<HTMLElement>("[id]")).map(
      (element) => element.id,
    );
    expect(new Set(ids).size).toBe(ids.length);

    for (const link of screen.getAllByRole("link")) {
      const targetId = link.getAttribute("href")?.slice(1);
      expect(targetId).toBeTruthy();
      expect(document.getElementById(targetId!)).not.toBeNull();
    }
  });

  it("renders loading as busy and blocks duplicate submission", async () => {
    let resolveAdapter!: (state: LoginFailureState) => void;
    const authenticate = vi.fn(
      () =>
        new Promise<LoginFailureState>((resolve) => {
          resolveAdapter = resolve;
        }),
    );
    render(<LoginForm authenticate={authenticate} />);
    const { submit } = enterValidCredentials();

    fireEvent.click(submit);
    expect(screen.getByRole("form")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "Signing in…" })).toBeDisabled();
    fireEvent.submit(screen.getByRole("form"));
    expect(authenticate).toHaveBeenCalledTimes(1);

    resolveAdapter("shell-unavailable");
    await screen.findByText("Sign-in is not available yet.");
  });

  it.each([
    [
      "invalid-credentials",
      "Sign-in failed. Check your email and password, then try again.",
    ],
    [
      "rate-limited",
      "Sign-in is temporarily unavailable. Please wait and try again.",
    ],
    [
      "network-error",
      "The sign-in service could not be reached. Check your connection and try again.",
    ],
    ["shell-unavailable", "Sign-in is not available yet."],
  ] as const)("renders the %s state", (state, copy) => {
    render(<LoginForm initialState={state} />);
    expect(screen.getByText(copy)).toBeVisible();
  });

  it("renders the explicit loading state", () => {
    render(<LoginForm initialState="loading" />);
    expect(screen.getByRole("form")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "Signing in…" })).toBeDisabled();
  });

  it("focuses a linked validation summary and associates field errors", async () => {
    render(<LoginForm />);
    fireEvent.click(fields().submit);

    const summary = document.querySelector(
      ".cd-login-error-summary",
    ) as HTMLElement;
    await waitFor(() => expect(summary).toHaveFocus());
    expect(summary).toHaveAttribute("role", "alert");
    expect(fields().email).toHaveAttribute("aria-invalid", "true");
    expect(fields().password).toHaveAttribute("aria-invalid", "true");

    fireEvent.click(screen.getByRole("link", { name: "Enter your password." }));
    expect(fields().password).toHaveFocus();
  });

  it.each(["invalid-credentials", "rate-limited", "network-error"] as const)(
    "preserves email and clears password after %s",
    async (state) => {
      render(<LoginForm authenticate={async () => state} />);
      const controls = enterValidCredentials();
      fireEvent.click(controls.submit);

      await screen.findByText((content) => content.includes("try again"));
      expect(controls.email).toHaveValue("editor@cosmetics.lk");
      expect(controls.password).toHaveValue("");
    },
  );

  it("maps a rejected adapter to network-error without exposing its message", async () => {
    render(
      <LoginForm
        authenticate={async () => {
          throw new Error("private adapter failure");
        }}
      />,
    );
    enterValidCredentials();
    fireEvent.click(fields().submit);

    expect(
      await screen.findByText(
        "The sign-in service could not be reached. Check your connection and try again.",
      ),
    ).toBeVisible();
    expect(document.body).not.toHaveTextContent("private adapter failure");
  });

  it("navigates only after a successful authentication result", async () => {
    render(
      <LoginForm
        redirectTo="/editor?project=abc"
        authenticate={async (_credentials, redirectTo) => ({
          status: "success",
          redirectTo,
        })}
      />,
    );
    enterValidCredentials();
    fireEvent.click(fields().submit);

    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/editor?project=abc"),
    );
    expect(refresh).toHaveBeenCalled();
  });
  it("uses projects as the standalone default destination", async () => {
    const authenticate = vi.fn(
      async (_credentials: unknown, redirectTo: string) => ({
        status: "success" as const,
        redirectTo,
      }),
    );
    render(<LoginForm authenticate={authenticate} />);
    enterValidCredentials();
    fireEvent.click(fields().submit);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/projects"));
    expect(authenticate.mock.calls[0][1]).toBe("/projects");
  });

  it("toggles password visibility with pressed state and matching labels", () => {
    render(<LoginForm />);
    const password = fields().password;
    const show = screen.getByRole("button", { name: "Show password" });
    expect(show).toHaveAttribute("type", "button");
    expect(show).toHaveAttribute("aria-pressed", "false");
    expect(password).toHaveAttribute("type", "password");

    fireEvent.click(show);
    const hide = screen.getByRole("button", { name: "Hide password" });
    expect(hide).toHaveAttribute("aria-pressed", "true");
    expect(password).toHaveAttribute("type", "text");
  });
});
