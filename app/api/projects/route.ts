import { projectHandler } from "@/lib/projects/projectHttp";
import { projectBody } from "@/lib/projects/projectHttp";
import {
  parseCursor,
  parseLimit,
  parseTitle,
  ProjectError,
} from "@/lib/projects/projectState";
import {
  projectRepository,
  type ProjectRepository,
} from "@/lib/projects/projectServer";
import { requireVerifiedUser } from "@/lib/auth/session";
export function createProjectsGet(
  repository: ProjectRepository = projectRepository,
  verify = requireVerifiedUser,
) {
  return projectHandler(async (request, user) => {
    const params = new URL(request.url).searchParams;
    if (
      [...params.keys()].some((k) => !["cursor", "limit"].includes(k)) ||
      params.getAll("cursor").length > 1 ||
      params.getAll("limit").length > 1
    )
      throw new ProjectError("VALIDATION");
    return Response.json(
      await repository.list(
        user.id,
        parseCursor(params.get("cursor")),
        parseLimit(params.get("limit")),
      ),
    );
  }, verify);
}
export function createProjectsPost(
  repository: ProjectRepository = projectRepository,
  verify = requireVerifiedUser,
) {
  return projectHandler(async (request) => {
    const body = await projectBody(request, ["title"]);
    return Response.json(
      {
        project: await repository.create(
          parseTitle(body.title, !Object.hasOwn(body, "title")),
        ),
      },
      { status: 201 },
    );
  }, verify);
}
export const GET = createProjectsGet();
export const POST = createProjectsPost();
