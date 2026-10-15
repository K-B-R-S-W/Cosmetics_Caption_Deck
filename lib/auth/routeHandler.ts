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
      return await handler(request, user);
    } catch (error) {
      if (error instanceof AuthenticationRequiredError) {
        return Response.json(
          { error: "Authentication required", errorCode: "AUTH_REQUIRED" },
          { status: 401 },
        );
      }
      throw error;
    }
  };
}
