// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useFormStatus } from "react-dom";
import { ContinueButton } from "./ContinueButton";
vi.mock("react-dom", async (original) => ({
  ...(await original<typeof import("react-dom")>()),
  useFormStatus: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it.each([false, true])(
  "Continue button pending=%s with no credential props",
  (pending) => {
    vi.mocked(useFormStatus).mockReturnValue({
      pending,
      data: null,
      method: null,
      action: null,
    } as ReturnType<typeof useFormStatus>);
    render(<ContinueButton />);
    const button = screen.getByRole("button");
    expect(button).toHaveTextContent(
      pending ? "Checking link\u2026" : "Continue",
    );
    expect(button).toHaveProperty("disabled", pending);
    if (pending)
      expect(screen.getByRole("status")).toHaveTextContent(
        "Checking link\u2026",
      );
    else expect(screen.queryByRole("status")).toBeNull();
  },
);
