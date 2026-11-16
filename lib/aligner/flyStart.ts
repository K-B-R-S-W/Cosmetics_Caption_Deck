import "server-only";

const FLY_MACHINES_API = "https://api.machines.dev/v1";

export type FlyStartResult = Readonly<{
  ok: boolean;
  status: number | null;
  reason?: "timeout" | "network" | "http";
}>;

export function flyStartFailureCode(result: FlyStartResult): string {
  if (result.status !== null) return `HTTP_${result.status}`;
  if (result.reason === "timeout") return "TIMEOUT";
  if (result.reason === "network") return "NETWORK";
  return "HTTP";
}

export async function startAlignerMachine(
  input: Readonly<{
    app: string;
    machineId: string;
    token: string;
    timeoutMs: number;
  }>,
  dependencies: Readonly<{ fetch?: typeof fetch }> = {},
): Promise<FlyStartResult> {
  const request = dependencies.fetch ?? fetch;
  const url = `${FLY_MACHINES_API}/apps/${encodeURIComponent(input.app)}/machines/${encodeURIComponent(input.machineId)}/start`;
  try {
    const response = await request(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.token}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(input.timeoutMs),
      cache: "no-store",
    });
    const ok = (response.status >= 200 && response.status < 300) || response.status === 409;
    return { ok, status: response.status, ...(ok ? {} : { reason: "http" as const }) };
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    return {
      ok: false,
      status: null,
      reason: name === "TimeoutError" || name === "AbortError" ? "timeout" : "network",
    };
  }
}
