import { projectDeletionRepository } from "@/lib/projects/projectDeletionServer";
import { projectHandler, projectBody } from "@/lib/projects/projectHttp";
import {
  isUuid,
  parseRevision,
  parseTitle,
  ProjectError,
} from "@/lib/projects/projectState";
import {
  projectRepository,
  type ProjectRepository,
} from "@/lib/projects/projectServer";
import { requireVerifiedUser } from "@/lib/auth/session";
type Context = { params: Promise<{ projectId: string }> };
export function createProjectPatch(
  repository: ProjectRepository = projectRepository,
  verify = requireVerifiedUser,
) {
  return projectHandler<Context>(async (request, _user, context) => {
    const { projectId } = await context.params;
    if (!isUuid(projectId)) throw new ProjectError("NOT_FOUND");
    const body = await projectBody(request, ["expectedRevision", "title"]);
    return Response.json({
      project: await repository.rename(
        projectId,
        parseRevision(body.expectedRevision),
        parseTitle(body.title),
      ),
    });
  }, verify);
}
export const PATCH = createProjectPatch();

export function createProjectDelete(
  repository = projectDeletionRepository,
  verify = requireVerifiedUser,
) {
  return projectHandler<Context>(async (request, _user, context) => {
    const { projectId } = await context.params;
    if (!isUuid(projectId)) throw new ProjectError("NOT_FOUND");
    const body = await projectBody(request, ["expectedRevision"]);
    const receipt = await repository.remove(
      projectId,
      parseRevision(body.expectedRevision),
    );
    return Response.json(receipt, {
      status: receipt.state === "deleting" ? 202 : 200,
    });
  }, verify);
}
export const DELETE = createProjectDelete();
