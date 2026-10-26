const AUTH_REQUIRED = "AUTH_REQUIRED";

type PreflightResponse = Readonly<{
  status: number;
  body: string;
  contentType?: string | null;
}>;

function isHtml(body: string, contentType?: string | null): boolean {
  return contentType?.toLowerCase().includes("text/html") === true
    || /^\s*<!doctype html/i.test(body)
    || /^\s*<html/i.test(body);
}

function errorCode(body: string): string | null {
  try {
    const parsed = JSON.parse(body) as { errorCode?: unknown };
    return typeof parsed.errorCode === "string" ? parsed.errorCode : null;
  } catch {
    return null;
  }
}

export function isProductionExecutorGateEnabled(
  environment: Readonly<Record<string, string | undefined>>,
): boolean {
  return environment.RUN_LIVE_DB_TESTS === "1"
    && environment.RUN_EXECUTOR_GATE === "1";
}

export function getProductionExecutorPreflightFailure(
  response: PreflightResponse,
): string | null {
  if (response.status === 401 && errorCode(response.body) === AUTH_REQUIRED) {
    return null;
  }
  if (isHtml(response.body, response.contentType)) {
    return "Production executor preflight failed: Vercel Deployment Protection returned HTML. Check the deployment bypass secret and Preview access configuration.";
  }
  if (response.status === 401) {
    return "Production executor preflight failed: the deployment bypass secret was rejected or the route did not return AUTH_REQUIRED.";
  }
  if (response.status === 403) {
    return "Production executor preflight failed: PREVIEW_URL points to a Production deployment or access to the route is forbidden.";
  }
  if (response.status === 404) {
    return "Production executor preflight failed: PREVIEW_URL is wrong or the production finalize route is not deployed.";
  }
  return `Production executor preflight failed: unexpected HTTP ${response.status}.`;
}

export function getPreviewEnvironmentProbeFailure(
  response: PreflightResponse,
): string | null {
  if (isHtml(response.body, response.contentType)) {
    return "Preview environment probe failed: Vercel Deployment Protection returned HTML. Check the deployment bypass secret.";
  }
  if (response.status === 403) {
    return "Executor gate refused to run: PREVIEW_URL resolves to a Production deployment.";
  }
  if (response.status === 410 || response.status === 401 || response.status === 500) return null;
  if (response.status === 404) {
    return "Preview environment probe failed: PREVIEW_URL is wrong or the existing spike route is not deployed.";
  }
  return `Preview environment probe failed: unexpected HTTP ${response.status}.`;
}

export function getVercelExecutionRegions(vercelId: string | null): {
  edgeRegion: string;
  functionRegion: string;
} {
  const [edgeRegion = "unknown", functionRegion = "unknown"] =
    vercelId?.split("::") ?? [];
  return {
    edgeRegion: edgeRegion || "unknown",
    functionRegion: functionRegion || "unknown",
  };
}
