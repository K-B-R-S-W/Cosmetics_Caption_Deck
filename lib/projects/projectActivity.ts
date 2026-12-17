/** What a project is doing right now, for the projects page. */
export type ProjectActivity = "generating" | "ready" | "empty";
export type ProjectActivityMap = Record<string, ProjectActivity>;

export const ACTIVE_JOB_STATUSES = ["reserved", "uploading", "queued", "processing"] as const;

export function deriveProjectActivity(
  projects: ReadonlyArray<{ id: string; firstCueId: unknown }>,
  activeJobProjectIds: Iterable<string>,
): ProjectActivityMap {
  const active = new Set(activeJobProjectIds);
  return Object.fromEntries(
    projects.map(({ id, firstCueId }) => [
      id,
      active.has(id) ? "generating" : firstCueId ? "ready" : "empty",
    ]),
  );
}

export function parseActivityResponse(value: unknown): ProjectActivityMap | null {
  if (!value || typeof value !== "object") return null;
  const activity = (value as { activity?: unknown }).activity;
  if (!activity || typeof activity !== "object" || Array.isArray(activity)) return null;
  const out: ProjectActivityMap = {};
  for (const [id, state] of Object.entries(activity)) {
    if (state !== "generating" && state !== "ready" && state !== "empty") return null;
    out[id] = state;
  }
  return out;
}
