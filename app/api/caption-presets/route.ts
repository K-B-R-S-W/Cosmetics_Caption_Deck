import type { User } from "@supabase/supabase-js";
import { readControlJson } from "@/lib/security/controlBody";

import { withVerifiedUser } from "@/lib/auth/routeHandler";
import {
  captionPresetError,
} from "@/lib/captions/presetApi";
import {
  captionPresetRepository,
  type CaptionPresetRepository,
} from "@/lib/captions/presetServer";
import { parseProjectStylePreset } from "@/lib/captions/presets";

type VerifyUser = () => Promise<User>;

export function createCaptionPresetListGet(options?: {
  verify?: VerifyUser;
  repository?: CaptionPresetRepository;
}) {
  const repository = options?.repository ?? captionPresetRepository;
  return withVerifiedUser(async (_request, user) => {
    const result = await repository.list(user.id).catch(() => ({
      data: null,
      errorCode: undefined,
    }));
    return result.data
      ? Response.json({ presets: result.data })
      : captionPresetError("PRESET_READ_FAILED", 500);
  }, options?.verify);
}

export function createCaptionPresetPost(options?: {
  verify?: VerifyUser;
  repository?: CaptionPresetRepository;
}) {
  const repository = options?.repository ?? captionPresetRepository;
  return withVerifiedUser(async (request, user) => {
    const body = await readControlJson(request).catch(() => null);
    const parsed = parseProjectStylePreset(
      body && typeof body === "object" && "preset" in body ? body.preset : null,
    );
    if (!parsed.ok) return captionPresetError("PRESET_INVALID", 400);

    const result = await repository.create(user.id, parsed.preset).catch(() => ({
      data: null,
      errorCode: undefined,
    }));
    if (result.data) return Response.json({ preset: result.data }, { status: 201 });
    if (result.errorCode === "23505") {
      return captionPresetError("PRESET_NAME_EXISTS", 409);
    }
    if (result.errorCode === "23514") {
      return captionPresetError("PRESET_LIMIT_REACHED", 409);
    }
    return captionPresetError("PRESET_WRITE_FAILED", 500);
  }, options?.verify);
}

export const GET = createCaptionPresetListGet();
export const POST = createCaptionPresetPost();
