import { fontImportEnabled } from "@/lib/userFonts/config";
import { isNewUiEnabled } from "@/lib/flags/newUi";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { EditorClient } from "@/components/editor/EditorClient";
import { requirePageUser } from "@/lib/auth/protectedPage";
import {
  DocumentError,
  type ProjectSnapshot,
} from "@/lib/projects/projectDocument";
import { projectPersistenceRepository } from "@/lib/projects/projectPersistenceServer";
import { projectMedia } from "@/lib/projects/projectMediaServer";
import { ProjectDocumentUnavailable } from "@/components/editor/ProjectDocumentUnavailable";

export const dynamic = "force-dynamic";

export default async function EditorPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string | string[] }>;
}) {
  const project = (await searchParams).project;
  const target =
    typeof project === "string"
      ? `/editor?${new URLSearchParams({ project })}`
      : "/editor";
  const user = await requirePageUser(target);
  if (Array.isArray(project)) notFound();
  let loadedProject: ProjectSnapshot | undefined;
  if (project !== undefined) {
    try {
      loadedProject = await projectPersistenceRepository.load(project, user.id);
    } catch (error) {
      if (
        !(error instanceof DocumentError) ||
        error.code !== "PROJECT_NOT_FOUND"
      )
        throw error;
      notFound();
    }
  }
  // Opening a project resets its 14 day clock, also when the browser's own request for it is lost.
  if (project !== undefined) after(() => projectMedia.keepAlive(user.id, project));
  if (loadedProject && "reason" in loadedProject) {
    return <ProjectDocumentUnavailable reason={loadedProject.reason} />;
  }
  return (
    <EditorClient
      key={`${user.id}:${project ?? "local"}`}
      fontImportEnabled={fontImportEnabled()}
      newUi={isNewUiEnabled()}
      projectId={project}
      accountId={user.id}
      loadedProject={loadedProject}
      userEmail={user.email ?? "Signed-in account"}
    />
  );
}
