import {
  projectHandler,
  projectBody,
  sameProjectOrigin,
} from "@/lib/projects/projectHttp";
import { isUuid, ProjectError } from "@/lib/projects/projectState";
import { projectRepository } from "@/lib/projects/projectServer";
import { requireVerifiedUser } from "@/lib/auth/session";

type Context = { params: Promise<{ projectId: string }> };
export function createProjectDuplicate(
  repository: Pick<typeof projectRepository, "duplicate"> = projectRepository,
  verify = requireVerifiedUser,
) {
  return projectHandler<Context>(async (request, _user, context) => {
    const { projectId } = await context.params;
    if (!isUuid(projectId)) throw new ProjectError("NOT_FOUND");
    if (!sameProjectOrigin(request)) throw new ProjectError("VALIDATION");
    if (request.body !== null) await projectBody(request, []);
    return Response.json(
      { project: await repository.duplicate(projectId) },
      { status: 201 },
    );
  }, verify);
}
export const POST = createProjectDuplicate();
