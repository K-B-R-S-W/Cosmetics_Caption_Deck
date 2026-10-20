import { EditorClient } from "@/components/editor/EditorClient";
import { requireVerifiedUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function EditorPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string | string[] }>;
}) {
  await requireVerifiedUser();
  const project = (await searchParams).project;
  return <EditorClient projectId={typeof project === "string" ? project : undefined} />;
}
