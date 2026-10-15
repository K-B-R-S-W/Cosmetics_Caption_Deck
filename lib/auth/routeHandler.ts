import "server-only";

import type { User } from "@supabase/supabase-js";

import { AuthenticationRequiredError, requireVerifiedUser } from "./session";

type VerifiedHandler<Context> = (
  request: Request,
  user: User,
  context: Context,
) => Response | Promise<Response>;

export function withVerifiedUser<Context = unknown>(
  handler: VerifiedHandler<Context>,
  verify: () => Promise<User> = requireVerifiedUser,
) {
  return async (request: Request, context?: Context): Promise<Response> => {
    try {
      const user = await verify();
      const response = await handler(request, user, context as Context);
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
