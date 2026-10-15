import "server-only";

import type { User } from "@supabase/supabase-js";

import { AuthenticationRequiredError, requireVerifiedUser } from "./session";

type VerifiedHandler = (
  request: Request,
  user: User,
) => Response | Promise<Response>;

export function withVerifiedUser(
  handler: VerifiedHandler,
  verify: () => Promise<User> = requireVerifiedUser,
) {
  return async (request: Request): Promise<Response> => {
    try {
      const user = await verify();
      const response = await handler(request, user);
      response.headers.set("Cache-Control", "no-store");
      return response;
    } catch (error) {
      if (error instanceof AuthenticationRequiredError) {
        return Response.json(
          { error: "Authentication required", errorCode: "AUTH_REQUIRED" },
          { status: 401, headers: { "Cache-Control": "no-store" } },
        );
      }
      throw error;
    }
  };
}
