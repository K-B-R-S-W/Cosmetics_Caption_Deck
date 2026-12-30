"use client";
import { Button } from "@/components/ui/Button";
import { useEffect } from "react";
import { reportClientException } from "@/lib/monitoring/client";
import { PROJECT_COPY } from "@/lib/projects/projectState";
export default function ProjectsError({
  error,
  retry,
}: {
  error: Error;
  retry: () => void;
}) {
  useEffect(() => { reportClientException("error_boundary", error); }, [error]);
  return (
    <main className="cd-project-main">
      <h1>Projects</h1>
      <div role="alert">
        <p>{PROJECT_COPY.BACKEND_FAILURE}</p>
        <Button onClick={retry}>Retry</Button>
      </div>
    </main>
  );
}
