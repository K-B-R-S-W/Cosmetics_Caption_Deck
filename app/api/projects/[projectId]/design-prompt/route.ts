import { requireVerifiedUser } from "@/lib/auth/session";
import { DEFAULT_DESIGN, captionsReady } from "@/lib/captions/design";
import { MAX_PROMPT_CHARS, validatePlans, type PromptCue } from "@/lib/captions/designPrompt";
import { layersOf, BASE_LAYER_ID } from "@/lib/captions/layers";
import { resolveSmartStyle } from "@/lib/captions/smartStyle";
import { limitCues } from "@/lib/captions/smartStyleServer";
import { geminiDesignChooser, type DesignChooser } from "@/lib/captions/designPromptServer";
import { DocumentError } from "@/lib/projects/projectDocument";
import { projectPersistenceRepository } from "@/lib/projects/projectPersistenceServer";
import { projectBody, projectHandler, sameProjectOrigin } from "@/lib/projects/projectHttp";
import { isUuid, ProjectError } from "@/lib/projects/projectState";
import { ProviderKeyError } from "@/lib/providerKeys/config";
import { allowSmartStyleCall } from "@/lib/security/smartStyleLimit";

type Context = { params: Promise<{ projectId: string }> };
const fail = (status: number, errorCode: string, error: string) => Response.json({ errorCode, error }, { status });

export function createDesignPromptPost(options?: {
  verify?: typeof requireVerifiedUser;
  load?: typeof projectPersistenceRepository.load;
  choose?: DesignChooser;
}) {
  const load = options?.load ?? projectPersistenceRepository.load.bind(projectPersistenceRepository);
  const choose = options?.choose ?? geminiDesignChooser;
  return projectHandler<Context>(async (request, user, context) => {
    const { projectId } = await context.params;
    if (!isUuid(projectId)) throw new ProjectError("NOT_FOUND");
    if (!sameProjectOrigin(request)) throw new ProjectError("VALIDATION");
    const body = await projectBody(request, ["prompt"]);
    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    if (!prompt || prompt.length > MAX_PROMPT_CHARS) throw new ProjectError("VALIDATION");
    // Only the owner of a project can ask, so the key is never spent for a stranger's project id.
    const snapshot = await load(projectId, user.id).catch((error: unknown) => {
      throw new ProjectError(error instanceof DocumentError && error.code === "PROJECT_NOT_FOUND" ? "NOT_FOUND" : "BACKEND_FAILURE");
    });
    if (snapshot.kind !== "current" && snapshot.kind !== "empty") throw new ProjectError("VALIDATION");
    const project = snapshot.document;
    const all = layersOf(project).flatMap((layer) => layer.hidden ? [] : layer.id === BASE_LAYER_ID ? project.cues : layer.cues)
      .slice().sort((a, b) => a.startMs - b.startMs);
    // Checked here as well as in the editor: there is nothing to style without captions.
    if (!captionsReady(all)) return fail(409, "CAPTIONS_NEEDED", "Transcribe your video first.");
    const cues = limitCues(all.map((cue) => ({ id: cue.id, text: cue.text, startMs: cue.startMs, endMs: cue.endMs })) as never) as unknown as PromptCue[];
    const design = resolveSmartStyle(project.smartStyle).design ?? DEFAULT_DESIGN;
    if (!(await allowSmartStyleCall(user.id))) return fail(429, "SMART_STYLE_RATE_LIMITED", "Please wait a few minutes before asking again.");
    try {
      const plans = validatePlans(await choose({ prompt, cues, design }, AbortSignal.timeout(70_000), user.id), cues, design.rules);
      return plans.length ? Response.json({ plan: plans[0], plans }) : fail(502, "SMART_STYLE_FAILED", "Could not make a design from that. Try other words.");
    } catch (error) {
      if (error instanceof ProviderKeyError) return fail(409, error.code, "Your Gemini key could not be used. Check it in Settings.");
      return fail(502, "SMART_STYLE_FAILED", "Could not make a design right now. Try again.");
    }
  }, options?.verify);
}
export const POST = createDesignPromptPost();
