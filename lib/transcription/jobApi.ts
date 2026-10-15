export const JOB_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type JobRouteContext = Readonly<{
  params: Promise<{ jobId: string }>;
}>;

export async function readJobId(
  context: JobRouteContext | undefined,
): Promise<string | null> {
  const jobId = context ? (await context.params).jobId : null;
  return typeof jobId === "string" && JOB_ID_PATTERN.test(jobId) ? jobId : null;
}

export async function hasUnexpectedBody(request: Request): Promise<boolean> {
  return (await request.text()).trim().length > 0;
}

export const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;
