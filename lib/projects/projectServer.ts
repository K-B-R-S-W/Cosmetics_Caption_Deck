import "server-only";
import { createClient } from "@/lib/supabase/server";
import {
  encodeCursor,
  projectSummary,
  ProjectError,
  type Cursor,
} from "./projectState";
export const PROJECT_COLUMNS =
  "id,title,updated_at,version,status,source_metadata";
function rpcError(error: { message?: string } | null) {
  // Only exact server-generated enums are exposed, never provider diagnostics.
  if (!error) return;
  if (error.message === "PROJECT_UNSUPPORTED")
    throw new ProjectError("PROJECT_UNSUPPORTED");
  for (const code of [
    "VALIDATION",
    "NOT_FOUND",
    "REVISION_CONFLICT",
    "LIMIT_REACHED",
  ] as const)
    if (error.message === `PROJECT_${code}`) throw new ProjectError(code);
  throw new ProjectError("BACKEND_FAILURE");
}
export const projectRepository = {
  async duplicate(id: string) {
    const client = await createClient();
    const { data, error } = await client.rpc("duplicate_owned_project", {
      p_project_id: id,
    });
    rpcError(error);
    if (!Array.isArray(data) || data.length !== 1)
      throw new ProjectError("BACKEND_FAILURE");
    return projectSummary(data[0]);
  },
  async list(ownerId: string, cursor: Cursor | null, limit: number) {
    const client = await createClient();
    let query = client
      .from("projects")
      .select(PROJECT_COLUMNS)
      .eq("owner_id", ownerId);
    if (cursor)
      query = query.or(
        `updated_at.lt.${cursor.updatedAt},and(updated_at.eq.${cursor.updatedAt},id.gt.${cursor.id})`,
      );
    const { data, error } = await query
      .order("updated_at", { ascending: false })
      .order("id", { ascending: true })
      .limit(limit + 1);
    if (error || !Array.isArray(data))
      throw new ProjectError("BACKEND_FAILURE");
    const projects = data.slice(0, limit).map(projectSummary);
    const last = projects.at(-1);
    return {
      projects,
      hasMore: data.length > limit,
      nextCursor:
        data.length > limit && last
          ? encodeCursor({ updatedAt: last.updatedAt, id: last.id })
          : null,
    };
  },
  async create(title: string) {
    const client = await createClient();
    const { data, error } = await client.rpc("create_owned_project", {
      p_title: title,
    });
    rpcError(error);
    if (!Array.isArray(data) || data.length !== 1)
      throw new ProjectError("BACKEND_FAILURE");
    return projectSummary(data[0]);
  },
  async rename(id: string, revision: number, title: string) {
    const client = await createClient();
    const { data, error } = await client.rpc("rename_owned_project", {
      p_project_id: id,
      p_expected_revision: revision,
      p_title: title,
    });
    rpcError(error);
    if (!Array.isArray(data) || data.length !== 1)
      throw new ProjectError("BACKEND_FAILURE");
    return projectSummary(data[0]);
  },
};
// Preserve the existing create/rename injection contract. Duplicate's route
// requests only its own method rather than widening unrelated route mocks.
export type ProjectRepository = Pick<
  typeof projectRepository,
  "list" | "create" | "rename"
>;
