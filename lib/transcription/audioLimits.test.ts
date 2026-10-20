import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { MAX_TRANSCRIPTION_AUDIO_BYTES } from "./audioLimits";

const migrationPath = path.resolve(
  process.cwd(),
  "supabase/migrations/20261015064700_phase2_step6_atomic_reservation.sql",
);

describe("client transcription audio ceiling", () => {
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
