import { describe, expect, it, vi } from "vitest";

import type { CaptionPresetRepository } from "@/lib/captions/presetServer";
import { nextDuplicatePresetName } from "@/lib/captions/presetApi";
import { createCaptionPresetDuplicatePost } from "./route";

const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PRESET_ID = "11111111-1111-4111-8111-111111111111";
const user = { id: USER_ID } as never;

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

describe("caption preset duplicate route", () => {
  it("generates bounded automatic copy suffixes", () => {
    expect(nextDuplicatePresetName("Clean", ["Clean", "Clean copy"]))
      .toBe("Clean copy 2");
    expect(nextDuplicatePresetName("x".repeat(60), []))
      .toBe(`${"x".repeat(55)} copy`);
  });

  it("uses the same 404 for missing and foreign presets", async () => {
    const handler = createCaptionPresetDuplicatePost({
      verify: async () => user,
      repository: repository({ duplicate: async () => ({ data: null }) }),
    });
    const response = await handler(
      new Request("http://localhost", { method: "POST" }),
      { params: Promise.resolve({ presetId: PRESET_ID }) },
    );
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ errorCode: "PRESET_NOT_FOUND" });
  });

  it("maps cap failures to a stable response without raw database text", async () => {
    const handler = createCaptionPresetDuplicatePost({
      verify: async () => user,
      repository: repository({
        duplicate: async () => ({
          data: null,
          errorCode: "CAPTION_PRESET_LIMIT_REACHED",
        }),
      }),
    });
    const response = await handler(
      new Request("http://localhost", { method: "POST" }),
      { params: Promise.resolve({ presetId: PRESET_ID }) },
    );
    const body = await response.text();
    expect(response.status).toBe(409);
    expect(body).toContain("PRESET_LIMIT_REACHED");
    expect(body).not.toContain("CAPTION_PRESET_LIMIT_REACHED");
  });
});
