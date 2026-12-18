import {
  projectHandler,
  projectBody,
  sameProjectOrigin,
} from "@/lib/projects/projectHttp";
import { isUuid, ProjectError } from "@/lib/projects/projectState";
import { projectRepository } from "@/lib/projects/projectServer";
import { requireVerifiedUser } from "@/lib/auth/session";
import { projectMedia as defaultMedia, type ProjectMedia } from "@/lib/projects/projectMediaServer";

type Context = { params: Promise<{ projectId: string }> };
export function createProjectDuplicate(
  repository: Pick<typeof projectRepository, "duplicate"> = projectRepository,
  verify = requireVerifiedUser,
  media: Pick<ProjectMedia, "copyMedia"> = defaultMedia,
) {
  return projectHandler<Context>(async (request, user, context) => {
    const { projectId } = await context.params;
    if (!isUuid(projectId)) throw new ProjectError("NOT_FOUND");
    if (!sameProjectOrigin(request)) throw new ProjectError("VALIDATION");
    if (request.body !== null) await projectBody(request, []);
    const project = await repository.duplicate(projectId);
    // The copy gets its own stored video. If that fails the duplicate still stands:
    // the editor offers the local reconnect as before.
    await media.copyMedia(user.id, projectId, project.id).catch(() => {});
    return Response.json({ project }, { status: 201 });
  }, verify);
}
export const POST = createProjectDuplicate();
