import { describe, expect, it, vi } from "vitest";

import { AuthenticationRequiredError } from "@/lib/auth/session";
import {
  createProjectDocument,
  createProjectStylePreset,
  type ProjectStylePreset,
} from "@/lib/captions";
import type { CaptionPresetRepository } from "@/lib/captions/presetServer";
import {
  createCaptionPresetListGet,
  createCaptionPresetPost,
} from "./route";

const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const user = { id: USER_ID } as never;

function preset(): ProjectStylePreset {
  const result = createProjectStylePreset("My style", createProjectDocument());
  if (!result.ok) throw new Error(result.error.message);
  return result.preset;
}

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

describe("caption preset collection route", () => {
  it("rejects signed-out list access before touching storage", async () => {
    const list = vi.fn();
    const handler = createCaptionPresetListGet({
      verify: async () => { throw new AuthenticationRequiredError(); },
      repository: repository({ list }),
    });
    const response = await handler(new Request("http://localhost/api/caption-presets"));
    expect(response.status).toBe(401);
    expect(list).not.toHaveBeenCalled();
  });

  it("returns the signed-in owner's validated presets without caching", async () => {
    const handler = createCaptionPresetListGet({
      verify: async () => user,
      repository: repository({ list: async () => ({ data: [] }) }),
    });
    const response = await handler(new Request("http://localhost/api/caption-presets"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ presets: [] });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("rejects malformed and newer preset documents before insertion", async () => {
    const create = vi.fn();
    const handler = createCaptionPresetPost({
      verify: async () => user,
      repository: repository({ create }),
    });
    for (const value of [null, { version: 99 }, { ...preset(), unknown: true }]) {
      const response = await handler(new Request("http://localhost/api/caption-presets", {
        method: "POST",
        body: JSON.stringify({ preset: value }),
      }));
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ errorCode: "PRESET_INVALID" });
    }
    expect(create).not.toHaveBeenCalled();
  });

  it("maps duplicate names and the owner cap without exposing database errors", async () => {
    for (const [databaseCode, publicCode] of [
      ["23505", "PRESET_NAME_EXISTS"],
      ["23514", "PRESET_LIMIT_REACHED"],
    ] as const) {
      const handler = createCaptionPresetPost({
        verify: async () => user,
        repository: repository({
          create: async () => ({ data: null, errorCode: databaseCode }),
        }),
      });
      const response = await handler(new Request("http://localhost/api/caption-presets", {
        method: "POST",
        body: JSON.stringify({ preset: preset() }),
      }));
      const body = await response.text();
      expect(response.status).toBe(409);
      expect(body).toContain(publicCode);
      expect(body).not.toContain(databaseCode);
    }
  });
});
