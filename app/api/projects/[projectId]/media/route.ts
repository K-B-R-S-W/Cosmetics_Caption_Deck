import { requireVerifiedUser } from "@/lib/auth/session";
import { projectBody, projectHandler, sameProjectOrigin } from "@/lib/projects/projectHttp";
import { requireSessionOwnedProject } from "@/lib/projects/projectAccessServer";
import { projectMedia as defaultMedia, type ProjectMedia } from "@/lib/projects/projectMediaServer";
import { isUuid, ProjectError } from "@/lib/projects/projectState";

type Context = { params: Promise<{ projectId: string }> };
const FIELDS = ["kind", "size", "type", "name", "lastModified"] as const;

function upload(body: Record<string, unknown>) {
  return {
    kind: body.kind as "video" | "thumb",
    size: body.size as number,
    type: body.type as string,
    name: (body.name ?? "") as string,
    lastModified: (body.lastModified ?? 0) as number,
  };
}

async function owned(context: Context, userId: string) {
  const { projectId } = await context.params;
  if (!isUuid(projectId)) throw new ProjectError("NOT_FOUND");
  await requireSessionOwnedProject(projectId, userId).catch(() => {
    throw new ProjectError("NOT_FOUND");
  });
  return projectId;
}

type Media = ProjectMedia;
export function createProjectMediaGet(media: Media = defaultMedia, verify = requireVerifiedUser) {
  // Opening a project's media also resets its 14 day clock.
  return projectHandler<Context>(async (_request, user, context) => {
    const projectId = await owned(context, user.id);
    return Response.json(await media.get(user.id, projectId));
  }, verify);
}
export function createProjectMediaPost(media: Media = defaultMedia, verify = requireVerifiedUser) {
  return projectHandler<Context>(async (request, user, context) => {
    const projectId = await owned(context, user.id);
    const body = await projectBody(request, FIELDS);
    return Response.json(await media.startUpload(user.id, projectId, upload(body)));
  }, verify);
}
export function createProjectMediaPatch(media: Media = defaultMedia, verify = requireVerifiedUser) {
  return projectHandler<Context>(async (request, user, context) => {
    const projectId = await owned(context, user.id);
    const body = await projectBody(request, [...FIELDS, "key"]);
    await media.completeUpload(user.id, projectId, { ...upload(body), key: body.key as string });
    return Response.json({ ok: true });
  }, verify);
}
export function createProjectMediaDelete(media: Media = defaultMedia, verify = requireVerifiedUser) {
  return projectHandler<Context>(async (request, user, context) => {
    if (!sameProjectOrigin(request)) throw new ProjectError("VALIDATION");
    const projectId = await owned(context, user.id);
    await media.removeMedia(user.id, projectId);
    return Response.json({ ok: true });
  }, verify);
}
export function createProjectMediaRoutes(media: Media = defaultMedia, verify = requireVerifiedUser) {
  return {
    GET: createProjectMediaGet(media, verify),
    POST: createProjectMediaPost(media, verify),
    PATCH: createProjectMediaPatch(media, verify),
    DELETE: createProjectMediaDelete(media, verify),
  };
}
export const GET = createProjectMediaGet();
export const POST = createProjectMediaPost();
export const PATCH = createProjectMediaPatch();
export const DELETE = createProjectMediaDelete();
