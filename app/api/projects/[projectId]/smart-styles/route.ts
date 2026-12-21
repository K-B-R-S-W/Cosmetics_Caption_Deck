import { requireVerifiedUser } from "@/lib/auth/session";
import { BASE_LAYER_ID, layersOf } from "@/lib/captions/layers";
import { geminiSuggester, limitCues, validateSuggestion, type Suggester } from "@/lib/captions/smartStyleServer";
import { DocumentError } from "@/lib/projects/projectDocument";
import { ProviderKeyError } from "@/lib/providerKeys/config";
import { projectPersistenceRepository } from "@/lib/projects/projectPersistenceServer";
import { projectBody, projectHandler, sameProjectOrigin } from "@/lib/projects/projectHttp";
import { isUuid, ProjectError } from "@/lib/projects/projectState";

type Context = { params: Promise<{ projectId: string }> };

/** A soft per-person limit on this server. It stops loops, not a determined person. */
const WINDOW_MS = 10 * 60_000;
const MAX_PER_WINDOW = 12;
const recent = new Map<string, number[]>();
function allowed(userId: string, now = Date.now()): boolean {
  const times = (recent.get(userId) ?? []).filter((time) => now - time < WINDOW_MS);
  if (times.length >= MAX_PER_WINDOW) { recent.set(userId, times); return false; }
  recent.set(userId, [...times, now]);
  return true;
}
export function resetSmartStyleLimitForTests(): void { recent.clear(); }

export function createSmartStylesPost(options?: {
  verify?: typeof requireVerifiedUser;
  load?: typeof projectPersistenceRepository.load;
  suggest?: Suggester;
}) {
  const load = options?.load ?? projectPersistenceRepository.load.bind(projectPersistenceRepository);
  const suggest = options?.suggest ?? geminiSuggester;
  return projectHandler<Context>(async (request, user, context) => {
    const { projectId } = await context.params;
    if (!isUuid(projectId)) throw new ProjectError("NOT_FOUND");
    if (!sameProjectOrigin(request)) throw new ProjectError("VALIDATION");
    const body = await projectBody(request, ["layerId"]);
    const layerId = typeof body.layerId === "string" ? body.layerId : BASE_LAYER_ID;
    // Loading by owner is the ownership check: someone else's project is "not found".
    const snapshot = await load(projectId, user.id).catch((error: unknown) => {
      throw new ProjectError(error instanceof DocumentError && error.code === "PROJECT_NOT_FOUND" ? "NOT_FOUND" : "BACKEND_FAILURE");
    });
    if (snapshot.kind !== "current" && snapshot.kind !== "empty") throw new ProjectError("VALIDATION");
    const layer = layersOf(snapshot.document).find((item) => item.id === layerId);
    if (!layer) throw new ProjectError("NOT_FOUND");
    const cues = limitCues((layer.id === BASE_LAYER_ID ? snapshot.document.cues : layer.cues).map((cue: { id: string; text: string }) => ({ id: cue.id, text: cue.text })));
    if (cues.length === 0) return Response.json({ marks: [] });
    if (!allowed(user.id)) return Response.json({ errorCode: "SMART_STYLE_RATE_LIMITED", error: "Please wait a few minutes before looking again." }, { status: 429 });
    try {
      const raw = await suggest(cues, AbortSignal.timeout(70_000), user.id);
      return Response.json({ marks: validateSuggestion(raw, cues) });
    } catch (error) {
      // A personal key that fails is never swapped for the shared one; say what to fix.
      if (error instanceof ProviderKeyError) {
        return Response.json({ errorCode: error.code, error: error.code === "KEY_REJECTED"
          ? "Google refused your Gemini key. Update it in Settings."
          : "Your Gemini key could not be used. Check it in Settings." }, { status: 409 });
      }
      return Response.json({ errorCode: "SMART_STYLE_FAILED", error: "Could not look for big moments. Try again." }, { status: 502 });
    }
  }, options?.verify);
}
export const POST = createSmartStylesPost();
