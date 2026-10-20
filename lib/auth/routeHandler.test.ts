import type { User } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

import { AuthenticationRequiredError } from "./session";
import { withVerifiedUser } from "./routeHandler";

describe("withVerifiedUser", () => {
  it("returns a structured 401 before downstream work", async () => {
    const downstream = vi.fn();
    const handler = withVerifiedUser(downstream, async () => {
      throw new AuthenticationRequiredError();
    });

    const response = await handler(
      new Request("https://captiondeck.test/api/protected"),
    );
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      error: "Authentication required",
      errorCode: "AUTH_REQUIRED",
    });
    expect(downstream).not.toHaveBeenCalled();
  });

  it("passes the verified user to the handler", async () => {
    const user = { id: "00000000-0000-4000-8000-000000000001" } as User;
    const handler = withVerifiedUser(
      async (_request, verifiedUser) =>
        Response.json({ userId: verifiedUser.id }),
      async () => user,
    );

    const response = await handler(
      new Request("https://captiondeck.test/api/protected"),
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({ userId: user.id });
  });

  it("passes Next.js route context through after verification", async () => {
    const user = { id: "00000000-0000-4000-8000-000000000001" } as User;
    const context = { params: Promise.resolve({ jobId: "job" }) };
    const handler = withVerifiedUser<typeof context>(
      async (_request, _verifiedUser, routeContext) =>
        Response.json({ jobId: (await routeContext.params).jobId }),
      async () => user,
    );
    const response = await handler(
      new Request("https://captiondeck.test/api/protected"),
      context,
    );
    await expect(response.json()).resolves.toEqual({ jobId: "job" });
  });
});
