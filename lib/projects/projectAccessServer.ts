import "server-only";

import {
  requireOwnedProject,
  ProjectNotFoundError,
} from "@/lib/auth/projectAccess";
import { createClient } from "@/lib/supabase/server";

// The caller already verified the session. This client carries that request's
// cookies and applies RLS; never substitute the privileged admin client here.
export async function requireSessionOwnedProject(
  projectId: string,
  userId: string,
) {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      projectId,
    )
  ) {
    throw new ProjectNotFoundError();
  }
  const client = await createClient();
  return requireOwnedProject(
    {
      async findOwnedProject(id, ownerId) {
        const { data, error } = await client
          .from("projects")
          .select("id,owner_id")
          .eq("id", id)
          .eq("owner_id", ownerId)
          .maybeSingle();
        if (error) throw new Error("PROJECT_LOOKUP_FAILED");
        return data;
      },
    },
    projectId,
    userId,
  );
}
