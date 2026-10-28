import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthenticationRequiredError, requireVerifiedUser } from "./session";
import { requirePageUser } from "./protectedPage";
import { redirect } from "next/navigation";

vi.mock("./session", async (original) => ({
  ...(await original<typeof import("./session")>()),
  requireVerifiedUser: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((target: string) => {
    throw new Error(`REDIRECT:${target}`);
  }),
}));
beforeEach(() => vi.clearAllMocks());

describe("protected page without proxy", () => {
  it("verifies once and returns the actual user", async () => {
    const user = { id: "owner" } as Awaited<
      ReturnType<typeof requireVerifiedUser>
    >;
    vi.mocked(requireVerifiedUser).mockResolvedValue(user);
    expect(await requirePageUser("/editor")).toBe(user);
    expect(requireVerifiedUser).toHaveBeenCalledTimes(1);
    expect(redirect).not.toHaveBeenCalled();
  });
  it.each([
    "/editor?project=abc",
    "https://foreign.invalid",
    "//foreign.invalid",
    "/login",
    "%ZZ",
  ])("sanitizes the unauthenticated return target %s", async (target) => {
    vi.mocked(requireVerifiedUser).mockRejectedValue(
      new AuthenticationRequiredError(),
    );
    await expect(requirePageUser(target)).rejects.toThrow("REDIRECT:/login?");
    const url = new URL(
      vi.mocked(redirect).mock.calls[0][0] as string,
      "https://local.invalid",
    );
    expect(url.pathname).toBe("/login");
    expect(url.searchParams.get("next")).toBe(
      target.startsWith("/editor?") ? target : "/projects",
    );
  });
  it("propagates unrelated failures", async () => {
    const error = new Error("backend unavailable");
    vi.mocked(requireVerifiedUser).mockRejectedValue(error);
    await expect(requirePageUser("/editor")).rejects.toBe(error);
    expect(redirect).not.toHaveBeenCalled();
  });
});
