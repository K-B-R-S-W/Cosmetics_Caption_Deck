import type { CaptionPresetDto } from "./presetApi";
import type { ProjectStylePreset } from "./presets";

export class CaptionPresetClientError extends Error {
  constructor(readonly code: string) {
    super("Caption preset request failed");
    this.name = "CaptionPresetClientError";
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: init?.body
        ? { "Content-Type": "application/json", ...init.headers }
        : init?.headers,
    });
  } catch {
    throw new CaptionPresetClientError("PRESET_NETWORK_ERROR");
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const code = body && typeof body === "object" &&
      "errorCode" in body && typeof body.errorCode === "string"
      ? body.errorCode
      : "PRESET_REQUEST_FAILED";
    throw new CaptionPresetClientError(code);
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

export async function listCaptionPresets(): Promise<readonly CaptionPresetDto[]> {
  const result = await request<{ presets: readonly CaptionPresetDto[] }>(
    "/api/caption-presets",
  );
  return result.presets;
}

export async function createCaptionPreset(
  preset: ProjectStylePreset,
): Promise<CaptionPresetDto> {
  const result = await request<{ preset: CaptionPresetDto }>(
    "/api/caption-presets",
    { method: "POST", body: JSON.stringify({ preset }) },
  );
  return result.preset;
}

export async function duplicateCaptionPreset(id: string): Promise<CaptionPresetDto> {
  const result = await request<{ preset: CaptionPresetDto }>(
    `/api/caption-presets/${encodeURIComponent(id)}/duplicate`,
    { method: "POST" },
  );
  return result.preset;
}

export async function renameCaptionPreset(
  id: string,
  name: string,
): Promise<CaptionPresetDto> {
  const result = await request<{ preset: CaptionPresetDto }>(
    `/api/caption-presets/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify({ name }) },
  );
  return result.preset;
}

export async function deleteCaptionPreset(id: string): Promise<void> {
  await request<void>(`/api/caption-presets/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}
