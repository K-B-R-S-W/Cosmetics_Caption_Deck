import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/protectedPage";
import { projectRepository } from "@/lib/projects/projectServer";
import { ProjectsDashboard } from "@/components/projects/ProjectsDashboard";
import { ProjectsPageV2 } from "@/components/projects/v2/ProjectsPageV2";
import { isNewUiEnabled } from "@/lib/flags/newUi";
import { PROJECT_DELETE_ENABLED } from "@/lib/projects/projectDeleteFlag";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };
export default async function ProjectsPage() {
  const user = await requirePageUser("/projects");
  const initialPage = await projectRepository.list(user.id, null, 20);
  const View = isNewUiEnabled() ? ProjectsPageV2 : ProjectsDashboard;
  return (
    <View
      key={user.id}
      initialPage={initialPage}
      userEmail={user.email ?? "Signed-in account"}
      accountId={user.id}
      deleteEnabled={PROJECT_DELETE_ENABLED}
    />
  );
}
