import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationPath = path.resolve(
  process.cwd(),
  "supabase/migrations/20261021044251_phase3_caption_presets_hardening.sql",
);
const migration = fs.readFileSync(migrationPath, "utf8");

describe("Phase 3 caption preset hardening migration", () => {
  it("alters rather than recreates caption_presets and preserves the existing RLS model", () => {
    expect(migration).not.toMatch(/create\s+table\s+(?:if\s+not\s+exists\s+)?public\.caption_presets/iu);
    expect(migration).toContain("alter table public.caption_presets");
    expect(migration).not.toMatch(/drop\s+policy/iu);
    expect(migration).not.toMatch(/drop\s+constraint\s+unique_preset_name_per_user/iu);
  });

  it("enforces trimmed names, object/version shape, and a document below 16 KB", () => {
    expect(migration).toMatch(/char_length\(pg_catalog\.btrim\(name\)\) between 1 and 60/iu);
    expect(migration).toMatch(/jsonb_typeof\(preset_document\) = 'object'/iu);
    expect(migration).toMatch(/jsonb_typeof\(preset_document -> 'version'\) = 'number'/iu);
    expect(migration).toMatch(/octet_length\(preset_document::text\) < 16384/iu);
  });

  it("serializes the unbypassable 50-preset cap by owner", () => {
    expect(migration).toMatch(/security definer/iu);
    expect(migration).toMatch(/set search_path = ''/iu);
    expect(migration).toMatch(/pg_advisory_xact_lock/iu);
    expect(migration).toMatch(/where owner_id = new\.owner_id/iu);
    expect(migration).toMatch(/if preset_count >= 50/iu);
    expect(migration).toMatch(/before insert or update of owner_id/iu);
  });

  it("keeps the trigger function unavailable to browser roles", () => {
    expect(migration).toMatch(/owner to postgres/iu);
    expect(migration).toMatch(
      /revoke all on function public\.enforce_caption_preset_limit\(\)[\s\S]*from public, anon, authenticated/iu,
    );
  });
});
