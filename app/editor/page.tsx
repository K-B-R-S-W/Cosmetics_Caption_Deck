import { notFound } from "next/navigation";
import { EditorClient } from "@/components/editor/EditorClient";
import { requirePageUser } from "@/lib/auth/protectedPage";
import { ProjectNotFoundError } from "@/lib/auth/projectAccess";
import { requireSessionOwnedProject } from "@/lib/projects/projectAccessServer";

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
  if (project !== undefined) {
    try {
      await requireSessionOwnedProject(project, user.id);
    } catch (error) {
      if (!(error instanceof ProjectNotFoundError)) throw error;
      notFound();
    }
  }
  return (
    <EditorClient
      projectId={project}
      userEmail={user.email ?? "Signed-in account"}
    />
  );
}
