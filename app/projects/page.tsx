import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/protectedPage";
import { projectRepository } from "@/lib/projects/projectServer";
import { ProjectsDashboard } from "@/components/projects/ProjectsDashboard";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };
export default async function ProjectsPage() {
  const user = await requirePageUser("/projects");
  const initialPage = await projectRepository.list(user.id, null, 20);
  return (
    <ProjectsDashboard
      key={user.id}
      initialPage={initialPage}
      userEmail={user.email ?? "Signed-in account"}
    />
  );
}
