import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const directory = path.resolve("supabase/migrations");
const matches = fs
  .readdirSync(directory)
  .filter((p) => p.endsWith("_phase5_stage_a_foundations.sql"));
const source =
  matches.length === 1
    ? fs.readFileSync(path.join(directory, matches[0]), "utf8")
    : "";
const sql = source
  .replace(/--[^\n]*/g, "")
  .replace(/\s+/g, " ")
  .toLowerCase()
  .trim();
const tables = [
  "profiles",
  "projects",
  "caption_presets",
  "transcription_jobs",
  "user_usage_daily",
  "cleanup_run_history",
  "transcription_reservation_config",
  "transcription_storage_capacity",
  "transcription_reservation_attempts",
  "transcription_execution_config",
  "transcription_execution_slots",
];
const safe =
  "id owner_id project_id expected_audio_bytes actual_audio_bytes status model attempt_count error_code requested_at uploaded_at started_at completed_at expires_at created_at updated_at upload_deadline_at".split(
    " ",
  );

describe("Phase 5 foundations SQL contracts (not SQL execution)", () => {
  it("resolves one CLI-generated migration and encloses changes in a bounded-lock transaction", () => {
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatch(/^\d{14}_phase5_stage_a_foundations[.]sql$/);
    expect(sql.trim()).toMatch(/^begin;/);
    expect(sql).toContain("set local lock_timeout = '5s'");
    expect(sql).toMatch(/commit; notify pgrst, 'reload schema';$/);
    expect(sql).not.toMatch(
      /create (?:or replace )?(?:function|table)|drop (?:table|column|constraint)|truncate\s/,
    );
    expect(sql).not.toMatch(/(?:insert into|delete from|update) public\./);
  });
  it("adds exactly legacy-safe fields and guarded project constraints", () => {
    expect(sql).toContain("add column if not exists source_fingerprint jsonb");
    expect(sql).toContain(
      "add column if not exists document_schema_version integer",
    );
    expect(sql).toContain(
      "add column if not exists status text not null default 'draft'",
    );
    expect(sql).not.toMatch(
      /(?:source_fingerprint|document_schema_version) (?:jsonb|integer) not null/,
    );
    expect(sql).toContain("version > 0");
    expect(sql).toContain(
      "document_schema_version is null or document_schema_version > 0",
    );
    expect(sql).toContain(
      "caption_document->'version' = to_jsonb(document_schema_version)",
    );
    expect(sql).toContain("source_fingerprint is null or");
    expect(sql).toContain("status in ('draft','ready')");
    expect(sql).toContain("jsonb_typeof(caption_document) = 'object'");
    expect(sql).toContain("jsonb_typeof(source_metadata) = 'object'");
    expect(sql).toContain("where (%s) is not true");
    expect(sql).toContain("phase5_incompatible_project_rows count=%");
    expect(sql).toContain("if found then");
    expect(sql).toContain(
      "existing.marker is distinct from 'phase5-stage-a:' || md5(existing.expression)",
    );
    expect(sql).toContain("check ((%s) is true) not valid");
    expect(sql).toContain("validate constraint %i");
  });
  it("checks full v1 fingerprint shape and rejects missing or JSON-null fields", () => {
    expect(sql).toContain(
      "source_fingerprint ?& array['version','size','lastmodified','duration','width','height','rotation','videocodec','audiocodec','samplesha256']",
    );
    for (const field of [
      "size",
      "lastmodified",
      "duration",
      "width",
      "height",
      "rotation",
    ])
      expect(sql).toContain(
        `jsonb_typeof(source_fingerprint->'${field}') = 'number'`,
      );
    for (const field of ["version", "samplesha256", "videocodec", "audiocodec"])
      expect(sql).toContain(
        `jsonb_typeof(source_fingerprint->'${field}') = 'string'`,
      );
    expect(sql).toContain("'^[0-9a-f]{64}$'");
    expect(sql).toContain("source_fingerprint->>'version' = 'v1'");
    expect(sql).toContain(
      "source_fingerprint->>'rotation' in ('0','90','180','270')",
    );
    expect(sql).toContain("case when source_fingerprint->>'duration'");
    expect(sql).toContain("else false end");
    expect(sql).toContain("check ((%s) is true)");
  });
  it("retains both update ownership predicates and removes only project DELETE", () => {
    const base = fs.readFileSync(
      path.join(directory, "20261003000000_phase2_schema.sql"),
      "utf8",
    );
    for (const [table, column] of [
      ["profiles", "id"],
      ["projects", "owner_id"],
      ["caption_presets", "owner_id"],
    ]) {
      const policy = base.match(
        new RegExp(`on public[.]${table} for update[\\s\\S]*?;`),
      )?.[0];
      expect(policy, table).toContain(
        `using ((select auth.uid()) = ${column})`,
      );
      expect(policy, table).toContain(
        `with check ((select auth.uid()) = ${column})`,
      );
    }
    expect(sql).toContain("p.cmd in ('select','update','delete')");
    expect(sql).toContain("p.cmd in ('insert','update')");
    expect(sql).toContain("phase5_policy_definition_drift");
    expect(sql).toContain("phase5_missing_owner_policy");
    expect(sql.match(/drop policy[^;]+;/g)).toEqual([
      'drop policy if exists "users can delete their own projects" on public.projects;',
    ]);
    expect(sql).not.toContain("create policy");
  });
  it("normalizes all eleven table ACLs and surviving column/sequence grants", () => {
    const normalize = sql.slice(sql.indexOf("do $normalize$"));
    for (const table of tables) expect(normalize).toContain(`'${table}'`);
    expect(normalize).toContain(
      "revoke all privileges on table public.%i from public, anon, authenticated, service_role",
    );
    expect(normalize).toContain(
      "revoke select (%s), insert (%s), update (%s), references (%s)",
    );
    expect(normalize).toContain("pg_catalog.pg_attribute");
    expect(normalize).toContain(
      "revoke all privileges on sequence %s from public, anon, authenticated, service_role",
    );
    expect(normalize).toContain(
      "grant usage, select on sequence %s to service_role",
    );
    expect(sql).toContain("phase5_unexpected_table_grantee");
    expect(sql).toContain("phase5_unexpected_column_grant");
    expect(sql).toContain("phase5_unexpected_sequence_grantee");
    expect(sql).toContain("phase5_unexpected_grant_option");
    expect(sql).toContain("a.grantee <> r.relowner");
  });
  it("grants only reviewed browser operations and the original safe job columns", () => {
    const grants = [
      ...sql.matchAll(/grant (.*?) on (?:public[.](\w+)) to authenticated;/g),
    ];
    expect(grants.map((m) => m[2]).sort()).toEqual(
      [
        "profiles",
        "profiles",
        "projects",
        "projects",
        "projects",
        "caption_presets",
        "caption_presets",
        "caption_presets",
        "user_usage_daily",
        "transcription_jobs",
      ].sort(),
    );
    const jobs = grants.filter((m) => m[2] === "transcription_jobs");
    expect(jobs).toHaveLength(1);
    expect(jobs[0][1]).toBe(`select(${safe.join(",")})`);
    expect(
      grants
        .filter((m) => m[2] === "projects")
        .some((m) => m[1].includes("delete")),
    ).toBe(false);
    expect(sql).toContain(
      "grant update(display_name) on public.profiles to authenticated",
    );
    for (const m of grants.filter((m) => m[1].startsWith("update(")))
      expect(m[1]).not.toMatch(/owner_id|created_at|updated_at|\bid\b/);
    expect(sql).not.toMatch(/grant [^;]+ to (?:public|anon);/);
  });
  it("preserves actual service-role consumers without changing any RPC or auth-trigger rights", () => {
    expect(sql).toContain(
      "grant select, update on public.transcription_reservation_config, public.transcription_storage_capacity to service_role",
    );
    expect(sql).toContain(
      "grant select, insert, delete on public.transcription_reservation_attempts to service_role",
    );
    expect(sql).toContain(
      "grant select, insert, delete on public.projects to service_role",
    );
    expect(sql).toContain(
      "grant select, insert, update, delete on public.caption_presets, public.transcription_jobs, public.user_usage_daily to service_role",
    );
    expect(sql).toContain(
      "grant select, insert on public.cleanup_run_history to service_role",
    );
    expect(sql).not.toMatch(
      /(?:grant|revoke|alter|create|drop)[^;]* on function|alter function|create (?:or replace )?function/,
    );
    expect(sql).not.toMatch(/revoke [^;]*from supabase_auth_admin/);
  });
  it("checks the dashboard index and does not create cloud buckets or touch Storage", () => {
    expect(sql).toContain(
      "create index if not exists idx_projects_owner_updated_id on public.projects(owner_id, updated_at desc, id)",
    );
    expect(sql).toContain("phase5_project_index_drift");
    expect(sql).toContain("'source_video_path'");
    expect(sql).not.toMatch(
      /(?:insert into|update|delete from|alter table) storage[.]|project_exports/,
    );
    expect(sql).not.toMatch(/grant [^;]* on storage[.]/);
  });
  it("provides a SELECT-only before/after catalog report with counts, not row payloads", () => {
    const verification = fs
      .readFileSync("supabase/verification/phase5_stage_a_readonly.sql", "utf8")
      .replace(/--[^\n]*/g, "");
    expect(verification.trim()).toMatch(/^WITH /);
    expect(verification).not.toMatch(
      /\b(?:INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|TRUNCATE|DO|CALL|COPY)\b\s+(?:INTO|FROM|TABLE|FUNCTION|\$)/i,
    );
    expect(verification).not.toContain("decrypted_secret");
    for (const table of tables) expect(verification).toContain(`('${table}')`);
    for (const section of [
      "tables_rls",
      "policies",
      "table_acls",
      "column_acls",
      "sequence_acls",
      "effective_table_privileges",
      "effective_column_privileges",
      "effective_sequence_privileges",
      "fk_index_coverage",
      "constraints",
      "function_security",
      "storage_buckets",
      "storage_policies",
      "legacy_invalid_counts",
    ])
      expect(verification).toContain(`'${section}'`);
    expect(verification).toContain("count(*) FROM project_scan");
  });
});
