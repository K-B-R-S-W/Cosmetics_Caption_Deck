import type { User } from "@supabase/supabase-js";

import { withVerifiedUser } from "@/lib/auth/routeHandler";
import { resolveSavedDesign } from "@/lib/captions/design";
import { savedDesignError, savedDesignRepository, type SavedDesignRepository, type SavedResult } from "@/lib/captions/savedDesignServer";
import { readControlJson } from "@/lib/security/controlBody";

type VerifyUser = () => Promise<User>;

export function createSavedDesignsGet(options?: { verify?: VerifyUser; repository?: SavedDesignRepository }) {
  const repository = options?.repository ?? savedDesignRepository;
  return withVerifiedUser(async (_request, user) => {
    const result = await repository.list(user.id).catch((): SavedResult<never> => ({ error: "failed" }));
    return "data" in result ? Response.json({ designs: result.data }) : savedDesignError(result);
  }, options?.verify);
}

export function createSavedDesignsPost(options?: { verify?: VerifyUser; repository?: SavedDesignRepository }) {
  const repository = options?.repository ?? savedDesignRepository;
  return withVerifiedUser(async (request, user) => {
    const body = await readControlJson(request).catch(() => null) as { name?: unknown; design?: unknown } | null;
    const name = typeof body?.name === "string" ? body.name.trim().replace(/\s+/gu, " ") : "";
    const design = resolveSavedDesign(body?.design);
    if (!name || [...name].length > 60 || !design) return Response.json({ errorCode: "SAVED_DESIGN_INVALID", error: "Give the design a name of up to 60 letters." }, { status: 400 });
    const result = await repository.save(user.id, name, design).catch((): SavedResult<never> => ({ error: "failed" }));
    return "data" in result ? Response.json({ design: result.data }, { status: 201 }) : savedDesignError(result);
  }, options?.verify);
}

export const GET = createSavedDesignsGet();
export const POST = createSavedDesignsPost();
