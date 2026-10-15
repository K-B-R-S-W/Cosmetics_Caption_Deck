// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import ErrorPage from "@/app/error";
import GlobalError, { GlobalErrorContent } from "@/app/global-error";

afterEach(cleanup);

describe("runtime error pages", () => {
  it("shows safe branded copy and invokes retry", () => {
    const retry = vi.fn();
    render(
      <ErrorPage
        error={new Error("private database message")}
        retry={retry}
      />,
    );

    expect(screen.getByAltText("Cosmetics.lk")).toBeVisible();
    expect(document.body).not.toHaveTextContent("private database message");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it("renders a complete global document without exposing raw errors", () => {
    const retry = vi.fn();
    const markup = renderToStaticMarkup(
      <GlobalError
        error={new Error("private signed URL")}
        retry={retry}
      />,
    );
    expect(markup).toContain("<html");
    expect(markup).toContain("<body");
    expect(markup).toContain("CaptionDeck needs to reload this view");
    expect(markup).not.toContain("private signed URL");

    render(<GlobalErrorContent retry={retry} />);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledOnce();
  });
});
