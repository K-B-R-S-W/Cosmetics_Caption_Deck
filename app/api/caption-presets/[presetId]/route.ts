import type { User } from "@supabase/supabase-js";
import { readControlJson } from "@/lib/security/controlBody";

import { withVerifiedUser } from "@/lib/auth/routeHandler";
import { captionPresetError } from "@/lib/captions/presetApi";
import {
  captionPresetRepository,
  type CaptionPresetRepository,
} from "@/lib/captions/presetServer";
import { validateProjectStylePresetName } from "@/lib/captions/presets";

type VerifyUser = () => Promise<User>;
type PresetRouteContext = Readonly<{
  params: Promise<{ presetId: string }>;
}>;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

async function presetId(context: PresetRouteContext | undefined): Promise<string | null> {
  const id = context ? (await context.params).presetId : null;
  return id && UUID_PATTERN.test(id) ? id : null;
}

export function createCaptionPresetPatch(options?: {
  verify?: VerifyUser;
  repository?: CaptionPresetRepository;
}) {
  const repository = options?.repository ?? captionPresetRepository;
  return withVerifiedUser<PresetRouteContext>(async (request, user, context) => {
    const id = await presetId(context);
    if (!id) return captionPresetError("PRESET_NOT_FOUND", 404);
    const body = await readControlJson(request).catch(() => null);
    const name = validateProjectStylePresetName(
      body && typeof body === "object" && "name" in body ? body.name : null,
    );
    if (!name.ok) return captionPresetError("PRESET_NAME_INVALID", 400);

    const result = await repository.rename(user.id, id, name.name).catch(() => ({
      data: null,
      errorCode: undefined,
    }));
    if (result.data) return Response.json({ preset: result.data });
    if (result.errorCode === "23505") {
      return captionPresetError("PRESET_NAME_EXISTS", 409);
    }
    return result.errorCode
      ? captionPresetError("PRESET_WRITE_FAILED", 500)
      : captionPresetError("PRESET_NOT_FOUND", 404);
  }, options?.verify);
}

export function createCaptionPresetDelete(options?: {
  verify?: VerifyUser;
  repository?: CaptionPresetRepository;
}) {
  const repository = options?.repository ?? captionPresetRepository;
  return withVerifiedUser<PresetRouteContext>(async (_request, user, context) => {
    const id = await presetId(context);
    if (!id) return captionPresetError("PRESET_NOT_FOUND", 404);
    const result = await repository.delete(user.id, id).catch(() => ({
      data: null,
      errorCode: undefined,
    }));
    if (result.data) return new Response(null, { status: 204 });
    return result.errorCode
      ? captionPresetError("PRESET_DELETE_FAILED", 500)
      : captionPresetError("PRESET_NOT_FOUND", 404);
  }, options?.verify);
}

export const PATCH = createCaptionPresetPatch();
export const DELETE = createCaptionPresetDelete();
