import "server-only";

type ProjectRecord = { id: string; owner_id: string };

type ProjectReader = {
  findOwnedProject: (
    projectId: string,
    userId: string,
  ) => Promise<ProjectRecord | null>;
};

export class ProjectNotFoundError extends Error {
  readonly code = "PROJECT_NOT_FOUND";
  readonly status = 404;

  constructor() {
    super("Project not found");
    this.name = "ProjectNotFoundError";
  }
}

export async function requireOwnedProject(
  reader: ProjectReader,
  projectId: string,
  userId: string,
): Promise<ProjectRecord> {
  const project = await reader.findOwnedProject(projectId, userId);
  if (!project || project.owner_id !== userId) throw new ProjectNotFoundError();
  return project;
}
