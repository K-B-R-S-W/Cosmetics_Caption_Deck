const EXECUTOR_CLAIM_ERROR_CODE = "EXECUTOR_JOB_CLAIM_FAILED";

type PreflightResponse = {
  status: number;
  body: string;
  contentType?: string | null;
};

function isHtmlResponse(body: string, contentType?: string | null): boolean {
  return (
    contentType?.toLowerCase().includes("text/html") === true ||
    /^\s*<!doctype html/i.test(body) ||
    /^\s*<html/i.test(body)
  );
}

function readErrorCode(body: string): string | undefined {
  try {
    const parsed = JSON.parse(body) as { errorCode?: unknown };
    return typeof parsed.errorCode === "string" ? parsed.errorCode : undefined;
  } catch {
    return undefined;
  }
}

export function getExecutorPreflightFailure({
  status,
  body,
  contentType,
}: PreflightResponse): string | null {
  if (status === 409 && readErrorCode(body) === EXECUTOR_CLAIM_ERROR_CODE) {
    return null;
  }

  if (isHtmlResponse(body, contentType)) {
    return "Executor preflight failed: deployment protection rejected the request. Check VERCEL_AUTOMATION_BYPASS_SECRET and the Vercel protection-bypass configuration.";
  }

  if (status === 401) {
    return body.includes("SPIKE_SECRET")
      ? "Executor preflight failed: SPIKE_SECRET does not match the Preview deployment. Check both values for trailing whitespace."
      : "Executor preflight failed: Vercel returned HTTP 401 before the executor could authenticate. Check VERCEL_AUTOMATION_BYPASS_SECRET and the Vercel protection-bypass configuration.";
  }

  if (status === 500 && body.includes("SPIKE_SECRET is not configured")) {
    return "Executor preflight failed: the Preview deployment lacks SPIKE_SECRET. Set it for Preview and redeploy.";
  }

  if (status === 403) {
    return "Executor preflight failed: PREVIEW_URL points to a Production deployment, where the spike executor is disabled.";
  }

  if (status === 404) {
    return "Executor preflight failed: PREVIEW_URL is wrong or the executor route is not deployed.";
  }

  if (status === 409) {
    return "Executor preflight failed: the endpoint returned HTTP 409 without errorCode EXECUTOR_JOB_CLAIM_FAILED.";
  }

  return `Executor preflight failed: unexpected HTTP ${status}.`;
}

export function sanitizeExecutorResponseBody(body: string): string {
  return body
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[URL_REMOVED]")
    .slice(0, 300);
}

export function getVercelRegions(vercelId: string | null): {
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
