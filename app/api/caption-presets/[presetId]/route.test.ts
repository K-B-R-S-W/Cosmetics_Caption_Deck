import { describe, expect, it, vi } from "vitest";

import { AuthenticationRequiredError } from "@/lib/auth/session";
import type { CaptionPresetRepository } from "@/lib/captions/presetServer";
import {
  createCaptionPresetDelete,
  createCaptionPresetPatch,
} from "./route";

const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PRESET_ID = "11111111-1111-4111-8111-111111111111";
const user = { id: USER_ID } as never;
const context = (presetId = PRESET_ID) => ({ params: Promise.resolve({ presetId }) });

function repository(
  overrides: Partial<CaptionPresetRepository>,
): CaptionPresetRepository {
  return {
    list: vi.fn(),
    create: vi.fn(),
    rename: vi.fn(),
    delete: vi.fn(),
    duplicate: vi.fn(),
    ...overrides,
  } as CaptionPresetRepository;
}

describe("individual caption preset route", () => {
  it("rejects signed-out mutation before repository access", async () => {
    const rename = vi.fn();
    const handler = createCaptionPresetPatch({
      verify: async () => { throw new AuthenticationRequiredError(); },
      repository: repository({ rename }),
    });
    const response = await handler(new Request("http://localhost/api/caption-presets/x", {
      method: "PATCH",
      body: JSON.stringify({ name: "Rename" }),
    }), context());
    expect(response.status).toBe(401);
    expect(rename).not.toHaveBeenCalled();
  });

  it("returns the same non-enumerating denial for missing and foreign presets", async () => {
    for (const mutation of ["rename", "delete"] as const) {
      const repo = repository({ [mutation]: async () => ({ data: null }) });
      const response = mutation === "rename"
        ? await createCaptionPresetPatch({ verify: async () => user, repository: repo })(
            new Request("http://localhost/api/caption-presets/id", {
              method: "PATCH",
              body: JSON.stringify({ name: "Renamed" }),
            }),
            context(),
          )
        : await createCaptionPresetDelete({ verify: async () => user, repository: repo })(
            new Request("http://localhost/api/caption-presets/id", { method: "DELETE" }),
            context(),
          );
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({
        error: "Preset not found.",
        errorCode: "PRESET_NOT_FOUND",
      });
    }
  });

  it("rejects invalid identifiers and names without a repository call", async () => {
    const rename = vi.fn();
    const handler = createCaptionPresetPatch({
      verify: async () => user,
      repository: repository({ rename }),
    });
    expect((await handler(new Request("http://localhost", {
      method: "PATCH",
      body: JSON.stringify({ name: "Valid" }),
    }), context("not-a-uuid"))).status).toBe(404);
    expect((await handler(new Request("http://localhost", {
      method: "PATCH",
      body: JSON.stringify({ name: " ".repeat(3) }),
    }), context())).status).toBe(400);
    expect(rename).not.toHaveBeenCalled();
  });
});
