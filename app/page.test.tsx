// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import HomePage, { dynamic } from "./page";
import {
  AuthenticationRequiredError,
  requireVerifiedUser,
} from "@/lib/auth/session";
import { redirect } from "next/navigation";
vi.mock("@/lib/auth/session", async (original) => ({
  ...(await original<typeof import("@/lib/auth/session")>()),
  requireVerifiedUser: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((target: string) => {
    throw new Error(`REDIRECT:${target}`);
  }),
}));
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);
it("redirects a verified signed-in visitor server-side to projects", async () => {
  vi.mocked(requireVerifiedUser).mockResolvedValue({ id: "owner" } as never);
  await expect(HomePage()).rejects.toThrow("REDIRECT:/projects");
  expect(redirect).toHaveBeenCalledExactlyOnceWith("/projects");
  expect(dynamic).toBe("force-dynamic");
});
it("preserves the signed-out landing page, Sign In link and client theme controls", async () => {
  vi.mocked(requireVerifiedUser).mockRejectedValue(
    new AuthenticationRequiredError(),
  );
  render(await HomePage());
  expect(
    screen.getByRole("heading", { name: "Cosmetics.lk CaptionDeck" }),
  ).toBeVisible();
  expect(screen.getByRole("link", { name: "Sign In" })).toHaveAttribute(
    "href",
    "/login",
  );
  expect(
    screen.getByRole("radiogroup", { name: "Interface theme selection" }),
  ).toBeVisible();
  expect(redirect).not.toHaveBeenCalled();
});
it("propagates unexpected verifier failures instead of redirecting or claiming signed out", async () => {
  vi.mocked(requireVerifiedUser).mockRejectedValue(new Error("LOOKUP_FAILED"));
  await expect(HomePage()).rejects.toThrow("LOOKUP_FAILED");
  expect(redirect).not.toHaveBeenCalled();
});
