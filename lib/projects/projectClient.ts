import {
  PROJECT_COPY,
  ProjectError,
  isUuid,
  parseTitle,
  parseRevision,
  sourceSummary,
  type ProjectSummary,
} from "./projectState";
import { notifyProjectUnavailable } from "./projectLocalCleanup";
export class ProjectSignedOut extends Error {}
export type ProjectPage = {
  projects: ProjectSummary[];
  hasMore: boolean;
  nextCursor: string | null;
};
function summary(value: unknown): ProjectSummary {
  const r = value as ProjectSummary;
  if (
    !r ||
    !isUuid(r.id) ||
    typeof r.title !== "string" ||
    typeof r.updatedAt !== "string" ||
    !Number.isFinite(Date.parse(r.updatedAt)) ||
    !["draft", "ready"].includes(r.status)
  )
    throw new ProjectError("BACKEND_FAILURE");
  parseTitle(r.title);
  parseRevision(r.revision);
  return {
    id: r.id,
    title: r.title,
    updatedAt: r.updatedAt,
    revision: r.revision,
    status: r.status,
    source: sourceSummary(r.source),
  };
}
async function call(
  path: string,
  method: string,
  signal?: AbortSignal,
  body?: unknown,
) {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      signal,
      cache: "no-store",
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ProjectError("BACKEND_FAILURE");
  }
  if (response.status === 401) throw new ProjectSignedOut();
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 404) {
      const id = path.split("/")[3];
      if (isUuid(id) && !signal?.aborted) notifyProjectUnavailable(id);
      throw new ProjectError("NOT_FOUND");
    }
    const code =
      data?.errorCode === "PROJECT_NOT_FOUND" ? "NOT_FOUND" : data?.errorCode;
    if (Object.hasOwn(PROJECT_COPY, code ?? ""))
      throw new ProjectError(code as keyof typeof PROJECT_COPY);
    throw new ProjectError("BACKEND_FAILURE");
  }
  return data;
}
export const projectClient = {
  async duplicate(id: string, signal?: AbortSignal) {
    return summary(
      (
        await call(
          `/api/projects/${encodeURIComponent(id)}/duplicate`,
          "POST",
          signal,
          {},
        )
      )?.project,
    );
  },
  async list(
    cursor: string | null = null,
    signal?: AbortSignal,
  ): Promise<ProjectPage> {
    const query = new URLSearchParams({ limit: "20" });
    if (cursor) query.set("cursor", cursor);
    const data = await call(`/api/projects?${query}`, "GET", signal);
    if (
      !Array.isArray(data?.projects) ||
      typeof data.hasMore !== "boolean" ||
      !(
        data.nextCursor === null ||
        (typeof data.nextCursor === "string" && data.nextCursor.length <= 512)
      )
    )
      throw new ProjectError("BACKEND_FAILURE");
    return {
      projects: data.projects.map(summary),
      hasMore: data.hasMore,
      nextCursor: data.nextCursor,
    };
  },
  async create(title: string, signal?: AbortSignal) {
    return summary(
      (await call("/api/projects", "POST", signal, { title }))?.project,
    );
  },
  async rename(project: ProjectSummary, title: string, signal?: AbortSignal) {
    return summary(
      (
        await call(
          `/api/projects/${encodeURIComponent(project.id)}`,
          "PATCH",
          signal,
          { title, expectedRevision: project.revision },
        )
      )?.project,
    );
  },
};
export function projectMessage(error: unknown) {
  return error instanceof ProjectError
    ? PROJECT_COPY[error.code]
    : PROJECT_COPY.BACKEND_FAILURE;
}
