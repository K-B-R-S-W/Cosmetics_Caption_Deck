import { decodeSavedSourceIdentity } from "@/lib/media/sourceIdentity";
import { notifyProjectUnavailable } from "./projectLocalCleanup";
import { isUuid } from "./projectState";
import {
  type ProjectSnapshot,
  type SaveInput,
  type SaveReceipt,
} from "./projectDocument";

// Non-enumerating: missing, foreign, deleting and purged projects all use this
// unavailable outcome. Only the separate owned receipt endpoint reveals state.
export type ProjectUnavailable = { kind: "not-found" };
export type TransportFailure = ProjectUnavailable | {
  kind:
    | "conflict"
    | "overflow"
    | "too-large"
    | "invalid"
    | "unsupported"
    | "signed-out"
    | "network"
    | "offline"
    | "failed";
};
export type Uncertain<G> = {
  kind: "uncertain";
  expectedRevision: number;
  generation: G;
};
export type SaveOutcome<G> =
  | ({ kind: "saved" | "unchanged" } & SaveReceipt)
  | TransportFailure
  | Uncertain<G>;
const errorKinds = {
  "400:VALIDATION": "invalid",
  "404:PROJECT_NOT_FOUND": "not-found",
  "409:REVISION_CONFLICT": "conflict",
  "409:REVISION_OVERFLOW": "overflow",
  "413:DOCUMENT_TOO_LARGE": "too-large",
  "422:DOCUMENT_INVALID": "invalid",
  "422:DOCUMENT_UNSUPPORTED": "unsupported",
  "503:BACKEND_FAILURE": "failed",
} as const;
function failure(response: Response, body: unknown): TransportFailure {
  if (response.status === 401) return { kind: "signed-out" };
  const code =
    body && typeof body === "object" && "errorCode" in body
      ? body.errorCode
      : "";
  const key = `${response.status}:${code}`;
  return {
    kind: Object.hasOwn(errorKinds, key)
      ? errorKinds[key as keyof typeof errorKinds]
      : "failed",
  };
}
const offline = () =>
  typeof navigator !== "undefined" && navigator.onLine === false;
const endpoint = (id: string) =>
  `/api/projects/${encodeURIComponent(id)}/document`;
export async function getProjectSnapshot(
  id: string,
  signal?: AbortSignal,
): Promise<{ kind: "loaded"; snapshot: ProjectSnapshot } | TransportFailure> {
  if (!isUuid(id)) return { kind: "not-found" };
  if (offline()) return { kind: "offline" };
  try {
    const response = await fetch(endpoint(id), {
      cache: "no-store",
      credentials: "same-origin",
      signal,
    });
    if (response.status === 401) return { kind: "signed-out" };
    if (response.status === 404) {
      if (!signal?.aborted) notifyProjectUnavailable(id);
      return { kind: "not-found" };
    }
    const body: unknown = await response.json();
    if (!response.ok) return failure(response, body);
    if (
      !body ||
      typeof body !== "object" ||
      !("kind" in body) ||
      !["empty", "current", "unsupported", "invalid"].includes(
        String(body.kind),
      )
    )
      return { kind: "failed" };
    if ("sourceFingerprint" in body) {
      try { (body as { sourceFingerprint: unknown }).sourceFingerprint = decodeSavedSourceIdentity(body.sourceFingerprint); }
      catch { return { kind: "failed" }; }
    }
    return { kind: "loaded", snapshot: body as ProjectSnapshot };
  } catch {
    return { kind: offline() ? "offline" : "network" };
  }
}
export async function saveProjectDocument<G>(
  id: string,
  input: SaveInput,
  generation: G,
  signal?: AbortSignal,
): Promise<SaveOutcome<G>> {
  if (!isUuid(id)) return { kind: "not-found" };
  if (signal?.aborted) return { kind: "network" };
  if (offline()) return { kind: "offline" };
  let body: string;
  try {
    body = JSON.stringify(input);
  } catch {
    return { kind: "invalid" };
  }
  // Once handed to fetch, neither rejection nor abort proves rollback.
  try {
    const response = await fetch(endpoint(id), {
      method: "PUT",
      body,
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      credentials: "same-origin",
      signal,
    });
    if (response.status === 401) return { kind: "signed-out" };
    if (response.status === 404) return { kind: "not-found" };
    if (response.status === 413) return { kind: "too-large" };
    let result: unknown;
    try {
      result = await response.json();
    } catch {
      return {
        kind: "uncertain",
        expectedRevision: input.expectedRevision,
        generation,
      };
    }
    if (!response.ok) return failure(response, result);
    if (
      !result ||
      typeof result !== "object" ||
      !("revision" in result) ||
      !("updatedAt" in result) ||
      !("changed" in result) ||
      typeof result.changed !== "boolean" ||
      typeof result.updatedAt !== "string" ||
      !Number.isFinite(Date.parse(result.updatedAt)) ||
      result.revision !== input.expectedRevision + (result.changed ? 1 : 0)
    )
      return {
        kind: "uncertain",
        expectedRevision: input.expectedRevision,
        generation,
      };
    return {
      kind: result.changed ? "saved" : "unchanged",
      revision: result.revision as number,
      updatedAt: result.updatedAt,
      changed: result.changed,
    };
  } catch {
    return {
      kind: "uncertain",
      expectedRevision: input.expectedRevision,
      generation,
    };
  }
}
