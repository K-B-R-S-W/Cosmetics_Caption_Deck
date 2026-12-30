import { after } from "next/server";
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
import { projectMedia } from "@/lib/projects/projectMediaServer";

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
  /** Told about each save: a project being edited is in use, however long ago it was opened. */
  onSaved: (ownerId: string, projectId: string) => void = () => {},
) {
  return guardedDocument<Context>(async (request, user, context) => {
    checkDocumentRequest(request);
    const { projectId } = await context.params;
    if (!isUuid(projectId)) throw new DocumentError("PROJECT_NOT_FOUND");
    const input = decodeSaveInput(await documentBody(request));
    const receipt = await repository.save(projectId, input);
    onSaved(user.id, projectId);
    return Response.json(receipt);
  }, verify);
}
export const GET = createDocumentGET();
export const PUT = createDocumentPUT(undefined, undefined, (ownerId, projectId) =>
  after(() => projectMedia.keepAlive(ownerId, projectId)));
