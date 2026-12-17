import { requireVerifiedUser } from "@/lib/auth/session";
import { projectHandler } from "@/lib/projects/projectHttp";
import { loadProjectActivity } from "@/lib/projects/projectActivityServer";

function createProjectActivityGet() {
  return projectHandler(
    async (_request, user) => Response.json({ activity: await loadProjectActivity(user.id) }),
    requireVerifiedUser,
  );
}

export const GET = createProjectActivityGet();
