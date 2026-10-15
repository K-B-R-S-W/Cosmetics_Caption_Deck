// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Input } from "./Input";

afterEach(cleanup);

describe("Input", () => {
  it("uses collision-safe generated IDs", () => {
    render(
      <>
        <Input label="Email" />
        <Input label="Email" />
      </>,
    );

    const inputs = screen.getAllByLabelText("Email");
    expect(inputs[0].id).toBeTruthy();
    expect(inputs[1].id).toBeTruthy();
    expect(inputs[0].id).not.toBe(inputs[1].id);
  });

  it("preserves a supplied ID and merges caller and error descriptions", () => {
    render(
      <Input
        id="account-email"
        label="Email"
        error="Enter a valid email address."
        aria-describedby="external-guidance"
      />,
    );

    expect(screen.getByLabelText("Email")).toHaveAttribute(
      "aria-describedby",
      "external-guidance account-email-error",
    );
    expect(screen.getByText("Enter a valid email address.")).not.toHaveAttribute(
      "role",
    );
  });

  it("merges helper text with a caller-supplied description", () => {
    render(
      <Input
        label="Password"
        helperText="Use your staff password."
        aria-describedby="password-policy"
      />,
    );

    const input = screen.getByLabelText("Password");
    expect(input.getAttribute("aria-describedby")).toBe(
      `password-policy ${input.id}-helper`,
    );
  });
});
