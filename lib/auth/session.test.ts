import type { User } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

import { AuthenticationRequiredError, verifyUser } from "./session";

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

  it("rejects an Auth transport failure without exposing its message", async () => {
    const client = {
      auth: {
        getUser: vi.fn().mockRejectedValue(new Error("private auth failure")),
      },
    };
    await expect(verifyUser(client)).rejects.toThrow("Authentication required");
    await expect(verifyUser(client)).rejects.not.toThrow(
      "private auth failure",
    );
  });

  it("returns a server-confirmed user", async () => {
    const user = { id: "00000000-0000-4000-8000-000000000001" } as User;
    await expect(verifyUser(verifier(user))).resolves.toBe(user);
  });
});
