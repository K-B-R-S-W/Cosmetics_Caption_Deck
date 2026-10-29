import { projectDeletionRepository } from "@/lib/projects/projectDeletionServer";
import { projectHandler } from "@/lib/projects/projectHttp";
import { isUuid, ProjectError } from "@/lib/projects/projectState";
import { requireVerifiedUser } from "@/lib/auth/session";
type Context = { params: Promise<{ projectId: string }> };
export function createDeletionGet(
  repository = projectDeletionRepository,
  verify = requireVerifiedUser,
) {
  return projectHandler<Context>(async (_request, _user, context) => {
    const { projectId } = await context.params;
    if (!isUuid(projectId)) throw new ProjectError("NOT_FOUND");
    return Response.json(await repository.status(projectId));
  }, verify);
}
export const GET = createDeletionGet();
