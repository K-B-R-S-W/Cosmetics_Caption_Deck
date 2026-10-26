import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { MAX_TRANSCRIPTION_AUDIO_BYTES } from "./audioLimits";
import { sourceLimitCode } from "./audioLimits";

const migrationPath = path.resolve(
  process.cwd(),
  "supabase/migrations/20261015064700_phase2_step6_atomic_reservation.sql",
);

describe("client transcription audio ceiling", () => {
  it.each([
    [{ sourceBytes: 150_000_001, sourceType: "video/mp4", durationSeconds: 1 }, "VIDEO_TOO_LARGE"],
    [{ sourceBytes: 100, sourceType: "video/mp4", durationSeconds: 240.251 }, "VIDEO_TOO_LONG"],
    [{ sourceBytes: 100, sourceType: "audio/wav", durationSeconds: 1 }, "VIDEO_TYPE_INVALID"],
    [{ sourceBytes: 100, sourceType: "video/mp4", durationSeconds: NaN }, "MEDIA_MISMATCH"],
    [{ sourceBytes: 150_000_000, sourceType: "video/quicktime", durationSeconds: 240.25 }, null],
    [{ sourceBytes: 100, sourceType: "video/webm", durationSeconds: 240 }, null],
  ])("validates shared source declarations %#", (input,code) => expect(sourceLimitCode(input)).toBe(code));
  it("matches the reservation config row and Storage bucket limit", () => {
    const sql = fs.readFileSync(migrationPath, "utf8")
      .replace(/--.*$/gm, " ")
      .replace(/\s+/g, " ")
      .toLowerCase();

    expect(MAX_TRANSCRIPTION_AUDIO_BYTES).toBe(16_777_216);
    expect(sql).toContain(
      "1000000000, 800000000, 16777216, 5, 60, null, null, 8100, 82800",
    );
    expect(sql).toContain("file_size_limit = 16777216");
  });
});
