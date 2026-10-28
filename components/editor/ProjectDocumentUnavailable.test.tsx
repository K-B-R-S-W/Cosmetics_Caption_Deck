// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ProjectDocumentUnavailable } from "./ProjectDocumentUnavailable";
afterEach(cleanup);
it.each([
  "FORMAT_UNSUPPORTED",
  "SCHEMA_MISMATCH",
  "DOCUMENT_INVALID",
  "DOCUMENT_TOO_LARGE",
] as const)("shows %s without an editor or mutation control", (reason) => {
  render(<ProjectDocumentUnavailable reason={reason} />);
  expect(screen.getByRole("heading")).toHaveTextContent(
    "Project cannot be opened for editing",
  );
  expect(
    screen.getByRole("link", { name: "Return to projects" }),
  ).toHaveAttribute("href", "/projects");
  expect(document.querySelector(".cd-editor-root")).toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
});
