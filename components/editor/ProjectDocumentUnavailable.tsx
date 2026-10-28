import Link from "next/link";
import type { LoadReason } from "@/lib/projects/projectDocument";
const reasons: Record<LoadReason, string> = {
  FORMAT_UNSUPPORTED: "This project uses an unsupported document format.",
  SCHEMA_MISMATCH:
    "This project's document format does not match its schema version.",
  DOCUMENT_INVALID: "This project's saved document could not be validated.",
  DOCUMENT_TOO_LARGE:
    "This project's saved document exceeds the supported size.",
};
export function ProjectDocumentUnavailable({ reason }: { reason: LoadReason }) {
  return (
    <main className="cd-document-unavailable">
      <h1>Project cannot be opened for editing</h1>
      <p>{reasons[reason]}</p>
      <p>The saved project has not been changed.</p>
      <Link href="/projects" className="cd-btn cd-btn-primary cd-btn-md">
        Return to projects
      </Link>
    </main>
  );
}
