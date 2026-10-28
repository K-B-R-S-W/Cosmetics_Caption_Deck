import { requireVerifiedUser } from "@/lib/auth/session";
import {
  checkDocumentRequest,
  documentBody,
  guardedDocument,
} from "@/lib/projects/projectDocumentHttp";
import { decodeSaveInput, DocumentError } from "@/lib/projects/projectDocument";
import { isUuid } from "@/lib/projects/projectState";
import {
  projectPersistenceRepository,
  type ProjectPersistenceRepository,
} from "@/lib/projects/projectPersistenceServer";

type Context = { params: Promise<{ projectId: string }> };
export function createDocumentGET(
  repository: ProjectPersistenceRepository = projectPersistenceRepository,
  verify = requireVerifiedUser,
) {
  return guardedDocument<Context>(async (_request, user, context) => {
    const { projectId } = await context.params;
    if (!isUuid(projectId)) throw new DocumentError("PROJECT_NOT_FOUND");
    return Response.json(await repository.load(projectId, user.id));
  }, verify);
}
export function createDocumentPUT(
  repository: ProjectPersistenceRepository = projectPersistenceRepository,
  verify = requireVerifiedUser,
) {
  return guardedDocument<Context>(async (request, _user, context) => {
    checkDocumentRequest(request);
    const { projectId } = await context.params;
    if (!isUuid(projectId)) throw new DocumentError("PROJECT_NOT_FOUND");
    const input = decodeSaveInput(await documentBody(request));
    return Response.json(await repository.save(projectId, input));
  }, verify);
}
export const GET = createDocumentGET();
export const PUT = createDocumentPUT();
