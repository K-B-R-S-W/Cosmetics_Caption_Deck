import { afterEach, describe, expect, it, vi } from "vitest";

import { createProjectDocument } from "./document";
import {
  CaptionPresetClientError,
  createCaptionPreset,
  deleteCaptionPreset,
  duplicateCaptionPreset,
  listCaptionPresets,
  renameCaptionPreset,
} from "./presetClient";
import { createProjectStylePreset } from "./presets";

afterEach(() => vi.unstubAllGlobals());

function preset() {
  const result = createProjectStylePreset("Saved", createProjectDocument());
  if (!result.ok) throw new Error(result.error.message);
  return result.preset;
}

describe("caption preset browser client", () => {
  it("uses only same-origin authenticated routes for every operation", async () => {
    const dto = {
      id: "11111111-1111-4111-8111-111111111111",
      preset: preset(),
      notices: [],
      createdAt: "2026-10-21T00:00:00Z",
      updatedAt: "2026-10-21T00:00:00Z",
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ presets: [dto] }))
      .mockResolvedValueOnce(Response.json({ preset: dto }, { status: 201 }))
      .mockResolvedValueOnce(Response.json({ preset: dto }, { status: 201 }))
      .mockResolvedValueOnce(Response.json({ preset: dto }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await listCaptionPresets();
    await createCaptionPreset(dto.preset);
    await duplicateCaptionPreset(dto.id);
    await renameCaptionPreset(dto.id, "Renamed");
    await deleteCaptionPreset(dto.id);

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/caption-presets",
      "/api/caption-presets",
      `/api/caption-presets/${dto.id}/duplicate`,
      `/api/caption-presets/${dto.id}`,
      `/api/caption-presets/${dto.id}`,
    ]);
  });

  it("surfaces only stable error codes, not raw response text", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(
      JSON.stringify({ errorCode: "PRESET_NAME_EXISTS", detail: "secret database text" }),
      { status: 409 },
    )));
    await expect(createCaptionPreset(preset())).rejects.toEqual(
      new CaptionPresetClientError("PRESET_NAME_EXISTS"),
    );
  });

  it("maps fetch failures to a stable network code", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("private URL"); }));
    await expect(listCaptionPresets()).rejects.toEqual(
      new CaptionPresetClientError("PRESET_NETWORK_ERROR"),
    );
  });
});
