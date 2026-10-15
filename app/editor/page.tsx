import { EditorClient } from "@/components/editor/EditorClient";
import { requireVerifiedUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function EditorPage() {
  await requireVerifiedUser();
  return <EditorClient />;
}
