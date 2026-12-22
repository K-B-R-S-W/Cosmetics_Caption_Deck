import type { User } from "@supabase/supabase-js";

import { withVerifiedUser } from "@/lib/auth/routeHandler";
import { savedDesignError, savedDesignRepository, type SavedDesignRepository, type SavedResult } from "@/lib/captions/savedDesignServer";

type VerifyUser = () => Promise<User>;
type Context = Readonly<{ params: Promise<{ designId: string }> }>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

export function createSavedDesignDelete(options?: { verify?: VerifyUser; repository?: SavedDesignRepository }) {
  const repository = options?.repository ?? savedDesignRepository;
  return withVerifiedUser<Context>(async (_request, user, context) => {
    const id = context ? (await context.params).designId : "";
    if (!UUID.test(id)) return Response.json({ errorCode: "SAVED_DESIGN_NOT_FOUND", error: "That design is gone." }, { status: 404 });
    const result = await repository.remove(user.id, id).catch((): SavedResult<never> => ({ error: "failed" }));
    return "data" in result ? new Response(null, { status: 204 }) : savedDesignError(result);
  }, options?.verify);
}

export const DELETE = createSavedDesignDelete();
