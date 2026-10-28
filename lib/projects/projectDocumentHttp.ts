import "server-only";
import { projectHandler, sameProjectOrigin } from "./projectHttp";
import {
  DOCUMENT_BODY_BYTES,
  DocumentError,
  jsonObject,
  parseBoundedJson,
} from "./projectDocument";
import type { requireVerifiedUser } from "@/lib/auth/session";

const statuses = {
  VALIDATION: 400,
  PROJECT_NOT_FOUND: 404,
  REVISION_CONFLICT: 409,
  REVISION_OVERFLOW: 409,
  DOCUMENT_TOO_LARGE: 413,
  DOCUMENT_INVALID: 422,
  DOCUMENT_UNSUPPORTED: 422,
  BACKEND_FAILURE: 503,
} as const;
export function documentFailure(error: unknown): Response {
  const code = error instanceof DocumentError ? error.code : "BACKEND_FAILURE";
  return Response.json({ errorCode: code }, { status: statuses[code] });
}
export function checkDocumentRequest(request: Request): void {
  if (
    !sameProjectOrigin(request) ||
    !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(
      request.headers.get("content-type") ?? "",
    )
  )
    throw new DocumentError("VALIDATION");
}
export async function documentBody(
  request: Request,
): Promise<Record<string, unknown>> {
  const reader = request.body?.getReader();
  if (!reader) throw new DocumentError("VALIDATION");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > DOCUMENT_BODY_BYTES) {
        await reader.cancel().catch(() => {});
        throw new DocumentError("DOCUMENT_TOO_LARGE");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    const body = parseBoundedJson(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    );
    if (
      !jsonObject(body) ||
      Object.keys(body).filter(key => key !== "sourceFingerprint").sort().join() !==
        "document,documentSchemaVersion,expectedRevision,sourceMetadata,title"
    )
      throw new DocumentError("VALIDATION");
    return body;
  } catch {
    throw new DocumentError("VALIDATION");
  }
}
type Verified = Awaited<ReturnType<typeof requireVerifiedUser>>;
// Catch document failures inside projectHandler so its small error enum never
// consumes them; its auth wrapper and final header pass also cover 401/errors.
export function guardedDocument<C>(
  handler: (request: Request, user: Verified, context: C) => Promise<Response>,
  verify?: typeof requireVerifiedUser,
) {
  return projectHandler<C>(async (request, user, context) => {
    try {
      return await handler(request, user, context);
    } catch (error) {
      return documentFailure(error);
    }
  }, verify);
}
