import type { User } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

import { AuthenticationRequiredError, AuthUnavailableError, verifyUser } from "./session";

function verifier(user: User | null, error: unknown = null) {
  return {
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user }, error }),
    },
  };
}

describe("verifyUser", () => {
  it.each([
    ["missing", null],
    ["malformed", { code: "bad_jwt" }],
    ["expired", { code: "session_expired" }],
  ])("rejects a %s session", async (_kind, error) => {
    await expect(verifyUser(verifier(null, error))).rejects.toEqual(
      expect.objectContaining<Partial<AuthenticationRequiredError>>({
        code: "AUTH_REQUIRED",
        status: 401,
      }),
    );
  });

  it("asks again when the sign-in service does not answer", async () => {
    const user = { id: "00000000-0000-4000-8000-000000000001" } as User;
    const getUser = vi.fn()
      .mockResolvedValueOnce({ data: { user: null }, error: { name: "AuthApiError", status: 503 } })
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ data: { user }, error: null });
    await expect(verifyUser({ auth: { getUser } })).resolves.toBe(user);
    expect(getUser).toHaveBeenCalledTimes(3);
  });

  it("does not ask again when the answer is no", async () => {
    const client = verifier(null, { code: "session_expired", status: 403 });
    await expect(verifyUser(client)).rejects.toBeInstanceOf(AuthenticationRequiredError);
    expect(client.auth.getUser).toHaveBeenCalledTimes(1);
  });

  it("reports an Auth outage as such, not as signed out, without exposing its message", async () => {
    const client = {
      auth: {
        getUser: vi.fn().mockRejectedValue(new Error("private auth failure")),
      },
    };
    await expect(verifyUser(client)).rejects.toBeInstanceOf(AuthUnavailableError);
    await expect(verifyUser(client)).rejects.not.toThrow(
      "private auth failure",
    );
  });

  it("returns a server-confirmed user", async () => {
    const user = { id: "00000000-0000-4000-8000-000000000001" } as User;
    await expect(verifyUser(verifier(user))).resolves.toBe(user);
  });
});
