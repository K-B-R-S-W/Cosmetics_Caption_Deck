import "server-only";
import { withVerifiedUser } from "@/lib/auth/routeHandler";
import { requireVerifiedUser } from "@/lib/auth/session";
import { ProjectError, PROJECT_COPY } from "./projectState";
export const PROJECT_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  "CDN-Cache-Control": "no-store",
  "Vercel-CDN-Cache-Control": "no-store",
};
export function sameProjectOrigin(request: Request): boolean {
  const origin = request.headers.get("Origin"),
    site = request.headers.get("Sec-Fetch-Site");
  if (site === "cross-site") return false;
  if (origin === null || origin === "null") return site === "same-origin";
  const url = new URL(request.url),
    host = request.headers.get("Host");
  return (
    origin === url.origin ||
    (host !== null &&
      /^[A-Za-z0-9.\-]{1,253}(:[0-9]{1,5})?$/.test(host) &&
      origin === `${url.protocol}//${host}`)
  );
}
// Read top-level JSON member spellings before JSON.parse can erase duplicates,
// including escaped names. Nested objects/arrays are invalid request fields.
function uniqueFields(text: string): void {
  const keys: string[] = [];
  const tokens =
    text.match(/"(?:[^"\\]|\\.)*"|[{}\[\]:,]|[^\s{}\[\]:,]+/g) ?? [];
  let depth = 0;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === "{" || t === "[") {
      depth++;
      if (depth > 1) throw new ProjectError("VALIDATION");
    }
    if (t === "}" || t === "]") depth--;
    if (depth === 1 && t.startsWith('"') && tokens[i + 1] === ":")
      keys.push(JSON.parse(t));
  }
  if (new Set(keys).size !== keys.length) throw new ProjectError("VALIDATION");
}
export async function projectBody(
  request: Request,
  fields: readonly string[],
): Promise<Record<string, unknown>> {
  if (
    !sameProjectOrigin(request) ||
    !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(
      request.headers.get("Content-Type") ?? "",
    )
  )
    throw new ProjectError("VALIDATION");
  const reader = request.body?.getReader();
  if (!reader) throw new ProjectError("VALIDATION");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4096) {
        await reader.cancel();
        throw new ProjectError("VALIDATION");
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
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    uniqueFields(text);
    const body = JSON.parse(text);
    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      Object.keys(body).some((k) => !fields.includes(k))
    )
      throw 0;
    return body;
  } catch {
    throw new ProjectError("VALIDATION");
  }
}
export function projectFailure(error: unknown): Response {
  const code = error instanceof ProjectError ? error.code : "BACKEND_FAILURE";
  const status = {
    PROJECT_REVISION_OVERFLOW: 409,
    PROJECT_DELETE_JOB_LIMIT: 409,
    PROJECT_DELETE_OWNER_DRIFT: 500,
    PROJECT_DELETE_USAGE_DRIFT: 500,
    PROJECT_DELETE_COMPLETION_DRIFT: 500,
    VALIDATION: 400,
    NOT_FOUND: 404,
    REVISION_CONFLICT: 409,
    LIMIT_REACHED: 409,
    PROJECT_UNSUPPORTED: 422,
    BACKEND_FAILURE: 503,
  }[code];
  return Response.json(
    {
      errorCode: code === "NOT_FOUND" ? "PROJECT_NOT_FOUND" : code,
      error: PROJECT_COPY[code],
      ...(code.startsWith("PROJECT_DELETE_") ||
      code === "PROJECT_REVISION_OVERFLOW"
        ? { retryable: false }
        : code === "BACKEND_FAILURE"
          ? { retryable: true }
          : {}),
    },
    { status },
  );
}
export function projectHandler<C>(
  handler: (
    request: Request,
    user: Awaited<ReturnType<typeof requireVerifiedUser>>,
    context: C,
  ) => Promise<Response>,
  verify = requireVerifiedUser,
) {
  const verified = withVerifiedUser<C>(handler, verify);
  return async (request: Request, context?: C) => {
    let response: Response;
    try {
      response = await verified(request, context);
    } catch (error) {
      response = projectFailure(error);
    }
    for (const [name, value] of Object.entries(PROJECT_HEADERS))
      response.headers.set(name, value);
    return response;
  };
}
