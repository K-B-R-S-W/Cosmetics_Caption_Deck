import { beforeEach, describe, expect, it, vi } from "vitest";
import { signOut } from "./actions";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
const logout = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(createClient).mockResolvedValue({
    auth: { signOut: logout },
  } as unknown as Awaited<ReturnType<typeof createClient>>);
});
describe("sign-out action", () => {
  it("throws safe copy for returned provider errors before redirect", async () => {
    logout.mockResolvedValue({
      error: { message: "private provider diagnostic" },
    });
    await expect(signOut()).rejects.toThrow(/^SIGN_OUT_FAILED$/);
    expect(redirect).not.toHaveBeenCalled();
    expect(logout).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
  });
  it("replaces thrown provider errors with a fixed safe error", async () => {
    logout.mockRejectedValue(new Error("private provider diagnostic"));
    await expect(signOut()).rejects.toThrow(/^SIGN_OUT_FAILED$/);
    expect(redirect).not.toHaveBeenCalled();
  });
  it("redirects only after successful local sign-out", async () => {
    logout.mockResolvedValue({ error: null });
    await expect(signOut()).rejects.toThrow(/^NEXT_REDIRECT$/);
    expect(redirect).toHaveBeenCalledExactlyOnceWith("/login");
    expect(logout).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
  });
});
