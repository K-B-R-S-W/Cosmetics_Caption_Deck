import { requireVerifiedUser } from "@/lib/auth/session";
import { projectHandler } from "@/lib/projects/projectHttp";
import { loadProjectStorageInfo } from "@/lib/projects/projectStorageInfoServer";

export function createProjectStorageGet(load = loadProjectStorageInfo, verify = requireVerifiedUser) {
  return projectHandler(async (_request, user) => Response.json(await load(user.id)), verify);
}
export const GET = createProjectStorageGet();
