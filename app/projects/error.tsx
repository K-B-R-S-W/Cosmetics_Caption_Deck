"use client";
import { Button } from "@/components/ui/Button";
import { PROJECT_COPY } from "@/lib/projects/projectState";
export default function ProjectsError({
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  return (
    <main className="cd-project-main">
      <h1>Projects</h1>
      <div role="alert">
        <p>{PROJECT_COPY.BACKEND_FAILURE}</p>
        <Button onClick={reset}>Retry</Button>
      </div>
    </main>
  );
}
