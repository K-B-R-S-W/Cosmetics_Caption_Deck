import { beforeEach, describe, expect, it, vi } from "vitest";
import { authenticateWithPassword, signOut } from "./actions";
import { createClient, createSignOutClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(), createSignOutClient: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
const logout = vi.fn();
const login = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(createClient).mockResolvedValue({
    auth: { signOut: logout, signInWithPassword: login },
  } as unknown as Awaited<ReturnType<typeof createClient>>);
  vi.mocked(createSignOutClient).mockResolvedValue({ auth: { signOut: logout } });
});

describe("sign-in destinations", () => {
  it.each([
    [undefined, "/projects"],
    ["/editor?project=owned#captions", "/editor?project=owned#captions"],
    ["https://evil.example/editor", "/projects"],
  ])(
    "uses the default or sanitized explicit target %s",
    async (target, expected) => {
      login.mockResolvedValue({
        data: { user: { id: "owner" }, session: {} },
        error: null,
      });
      expect(
        await authenticateWithPassword(
          { email: "staff@example.invalid", password: "synthetic-password" },
          target,
        ),
      ).toEqual({ status: "success", redirectTo: expected });
    },
  );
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

it("uses the buffered factory exclusively for sign-out and the shared factory for login",async()=>{
 login.mockResolvedValue({data:{user:{id:"owner"},session:{}},error:null});await authenticateWithPassword({email:"staff@example.invalid",password:"synthetic-password"});
 expect(createClient).toHaveBeenCalledOnce();expect(createSignOutClient).not.toHaveBeenCalled();vi.clearAllMocks();
 logout.mockResolvedValue({error:null});await expect(signOut()).rejects.toThrow("NEXT_REDIRECT");expect(createSignOutClient).toHaveBeenCalledOnce();expect(createClient).not.toHaveBeenCalled();
});
