/** What the projects page needs about stored videos and the 14 day clock. */
export type ProjectStorageInfo = { daysLeft: number; warning: boolean; thumbnailUrl: string | null };
export type ProjectStorageMap = Record<string, ProjectStorageInfo>;
export type ProjectStorageResponse = { enabled: boolean; autoDelete: boolean; projects: ProjectStorageMap };

export function parseStorageResponse(value: unknown): ProjectStorageResponse | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Partial<ProjectStorageResponse>;
  if (typeof v.enabled !== "boolean" || typeof v.autoDelete !== "boolean" || !v.projects || typeof v.projects !== "object") return null;
  const projects: ProjectStorageMap = {};
  for (const [id, info] of Object.entries(v.projects)) {
    const i = info as Partial<ProjectStorageInfo>;
    if (typeof i?.daysLeft !== "number" || typeof i.warning !== "boolean") return null;
    projects[id] = { daysLeft: i.daysLeft, warning: i.warning, thumbnailUrl: typeof i.thumbnailUrl === "string" ? i.thumbnailUrl : null };
  }
  return { enabled: v.enabled, autoDelete: v.autoDelete, projects };
}
