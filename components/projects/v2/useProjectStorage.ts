"use client";
import { useEffect, useState } from "react";
import { parseStorageResponse, type ProjectStorageMap } from "@/lib/projects/projectStorageInfo";

/** Stored thumbnails and the deletion warning. Empty until loaded, and when storage is off. */
export function useProjectStorage(refreshKey: unknown): ProjectStorageMap {
  const [projects, setProjects] = useState<ProjectStorageMap>({});
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/projects/storage", { cache: "no-store", signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => {
        const next = parseStorageResponse(body);
        if (next && !controller.signal.aborted) setProjects(next.projects);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [refreshKey]);
  return projects;
}
