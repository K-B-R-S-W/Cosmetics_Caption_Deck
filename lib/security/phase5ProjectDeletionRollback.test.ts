import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

const filename = "supabase/rollback/phase5_stage_f_f1_rollback.sql";
const read = (file: string) => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const rollback = read(filename);
const f1Name = "20261029035714_phase5_stage_f_project_deletion.sql";
const f1 = read(`supabase/migrations/${f1Name}`);
const md5 = (text: string) => createHash("md5").update(text.replace(/\r\n/g, "\n")).digest("hex");
const normalize = (text: string) => text.replace(/--[^\n]*/g, "").replace(/\s+/g, " ").toLowerCase();
function definitions(text: string) {
  return [...text.matchAll(/CREATE OR REPLACE FUNCTION\s+([\w.]+)\s*\((.*?)\)(.*?)\bAS\s+(\$\w*\$)(.*?)\4\s*;/gis)].map((m) => ({
    name: m[1],
    signature: `${m[1]}(${m[2].split(",").filter((a) => a.trim()).map((a) => a.trim().split(/\s+/).slice(1).join(" ").replace(/\s+default\s+.*/i, "").toLowerCase().replace(/timestamptz/g, "timestamp with time zone")).join(",")})`,
    source: m[0], header: m[3], body: m[5],
  }));
}
const restored = definitions(rollback);
const historical = new Map<string, ReturnType<typeof definitions>[number]>();
for (const name of fs.readdirSync("supabase/migrations").filter((name) => name.endsWith(".sql") && name < f1Name).sort()) {
  for (const fn of definitions(read(path.join("supabase/migrations", name)))) historical.set(fn.signature, fn);
}
const signatures = [
  "project_private.create_owned_project(text)",
  "project_private.rename_owned_project(uuid,integer,text)",
  "project_private.duplicate_owned_project(uuid)",
  "project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)",
  "project_private.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb)",
  "public.reserve_transcription_job(uuid,uuid,bigint,uuid,text)",
  "public.reserve_transcription_media(uuid,uuid,bigint,uuid,text,bigint,text,double precision)",
  "public.claim_transcription_job(uuid,uuid,text)",
  "public.retry_transcription_job(uuid,uuid,text)",
  "public.complete_transcription_job(uuid,text,jsonb,jsonb)",
  "public.fail_transcription_job(uuid,text,text)",
  "public.acquire_transcription_slot(uuid,text)",
  "public.release_transcription_slot(uuid,text)",
  "public.set_transcription_progress(uuid,text,text,integer)",
  "public.cancel_transcription_job(uuid,uuid)",
  "public.reject_transcription_upload(uuid,uuid,text)",
  "public.cleanup_expired_jobs(integer)",
  "public.claim_pending_storage_cleanup(integer,integer)",
  "public.mark_storage_cleanup_succeeded(uuid,uuid)",
  "public.mark_storage_cleanup_failed(uuid,uuid,text)",
  "public.recover_stale_leases()",
] as const;
const endpoints = [
  "project_private.delete_owned_project(uuid,integer)", "public.delete_owned_project(uuid,integer)",
  "project_private.project_deletion_status(uuid)", "public.project_deletion_status(uuid)",
  "project_private.purge_deleted_projects(uuid[],timestamp with time zone,integer)",
  "public.purge_deleted_projects(uuid[],timestamp with time zone,integer)",
  "project_private.project_deletion_ops()", "public.project_deletion_ops()",
] as const;
const finalCheck = rollback.match(/DO \$verify_restored\$([\s\S]*?)\$verify_restored\$;/)![1];
const finalRows = [...finalCheck.matchAll(/\('([^']+)','([0-9a-f]{32})','(sql|plpgsql)',(true|false)\)/g)];
const f1Preflight = f1.match(/DO \$preflight\$([\s\S]*?)\$preflight\$;/)![1];
const f1Rows = [...f1Preflight.matchAll(/\('([^']+)',true,(true|false),(true|false),(true|false),ARRAY\['([0-9a-f]{32})'/g)];

describe("Stage 5F F1 rollback static contracts - SQL NOT executed", () => {
  it("is manual-only outside migrations and enclosed in one bounded transaction", () => {
    expect(filename).toMatch(/^supabase\/rollback\//);
    expect(fs.readdirSync("supabase/migrations")).not.toContain(path.basename(filename));
    expect(rollback.startsWith("-- NOT TO BE RUN unless the F1 migration was applied and a smoke test failed.")).toBe(true);
    expect(rollback).toContain("BEGIN;\nSET LOCAL lock_timeout = '5s';");
    expect(rollback.indexOf("pg_advisory_xact_lock(53715,1)")).toBeLessThan(rollback.indexOf("LOCK TABLE"));
    expect(rollback.indexOf("LOCK TABLE")).toBeLessThan(rollback.indexOf("CREATE OR REPLACE FUNCTION"));
    expect(rollback).toMatch(/\$verify_restored\$;\s*COMMIT;\s*NOTIFY pgrst, 'reload schema';\s*$/);
    expect(normalize(rollback)).not.toMatch(/cron\.schedule|alter default privileges|on all functions|on all tables/);
  });
  it("restores exactly the 21 requested signatures without redefining new endpoints", () => {
    expect(restored.map((fn) => fn.signature)).toEqual(signatures);
    expect(finalRows.map((row) => row[1])).toEqual(signatures);
    for (const endpoint of endpoints) expect(restored.some((fn) => fn.signature === endpoint)).toBe(false);
  });
  it.each(signatures)("restores the exact pre-F1 source and old hash for %s", (signature) => {
    const original = historical.get(signature)!;
    const fn = restored.find((fn) => fn.signature === signature)!;
    expect(original).toBeDefined(); expect(fn).toBeDefined();
    expect(fn.source).toBe(original.source);
    expect(fn.body).not.toContain("project_private.deletion_gate()");
    const row = finalRows.find((row) => row[1] === signature)!;
    expect(row[2]).toBe(md5(original.body));
    expect(row[2]).toBe(f1Rows.find((row) => row[1] === signature)![5]);
    expect(row[3]).toBe(original.header.match(/language\s+(\w+)/i)![1].toLowerCase());
    expect(normalize(fn.header)).toContain("security definer");
    expect(normalize(fn.header)).toContain("set search_path = ''");
  });
  it("restores SQL language for cleanup claims and slot release", () => {
    for (const name of ["public.claim_pending_storage_cleanup", "public.release_transcription_slot"]) {
      expect(normalize(restored.find((fn) => fn.name === name)!.header)).toContain("language sql");
    }
  });
  it("retains deletion data, columns, constraints and new functions without data DML", () => {
    const sql = normalize(rollback);
    expect(sql).not.toMatch(/drop\s+(?:table|column|constraint|schema|function)|alter\s+table|truncate/);
    expect(sql).not.toMatch(/(?:delete from|update|insert into)\s+project_private\.project_deletions/);
    expect(rollback).toContain("F1_ROLLBACK_REQUIRES_APPLIED_FOUNDATION");
    expect(rollback).toContain("F1_ROLLBACK_UNFINISHED_DELETION_REQUIRES_REVIEW");
    expect(rollback).toContain("FROM public.projects WHERE deletion_requested_at IS NOT NULL OR deleted_at IS NOT NULL OR purge_after IS NOT NULL");
    expect(rollback).toContain("FROM project_private.project_deletions WHERE state<>'purged'");
    expect(rollback).not.toMatch(/(?:DELETE FROM|UPDATE)\s+supabase_migrations\./i);
  });
  it("drops all twelve F1 triggers and no unrelated trigger", () => {
    const drops = [...rollback.matchAll(/DROP TRIGGER IF EXISTS (\w+) ON public\.(\w+);/g)].map((m) => `${m[2]}:${m[1]}`);
    const statementTables = f1.match(/FOREACH table_name IN ARRAY ARRAY\[([^\]]+)\]/)![1].match(/'[^']+'/g)!.map((name) => name.slice(1, -1));
    expect(drops).toEqual([
      ...statementTables.map((table) => `${table}:phase5f_statement_gate`),
      "projects:phase5f_project_guard", "transcription_jobs:phase5f_job_guard", "profiles:phase5f_account_guard",
    ]);
    expect(drops).toHaveLength(12);
    expect(finalCheck).toContain("F1_ROLLBACK_TRIGGER_REMAINS");
    expect(finalCheck).toContain("pg_catalog.left(t.tgname,8)='phase5f_'");
  });
  it("restores only the two exact prior owner read predicates", () => {
    const policies = [...rollback.matchAll(/ALTER POLICY "([^"]+)" ON public\.(\w+)\s+USING \(\(select auth\.uid\(\)\) = owner_id\);/g)];
    expect(policies.map((m) => m.slice(1))).toEqual([
      ["Users can view their own projects", "projects"],
      ["Users can view their own transcription jobs", "transcription_jobs"],
    ]);
    expect(rollback.match(/ALTER POLICY/g)).toHaveLength(2);
    expect(finalCheck).toContain("q IS DISTINCT FROM 'selectauth.uid=owner_id'");
  });
  it.each(endpoints)("disables application EXECUTE while retaining %s", (signature) => {
    expect(rollback).toContain(`REVOKE ALL ON FUNCTION ${signature} FROM PUBLIC, anon, authenticated, service_role;`);
    expect(finalCheck).toContain(`('${signature}')`);
    expect(rollback).not.toContain(`DROP FUNCTION ${signature}`);
    const current = definitions(f1).find((fn) => fn.signature === signature)!;
    expect(rollback).toContain(`('${signature}','${md5(current.body)}',`);
  });
  it("fails the entire transaction on hash/language/ACL mismatch and disables every app role", () => {
    expect(finalRows).toHaveLength(21);
    expect(finalCheck).toContain("pg_catalog.md5(pg_catalog.replace(p.prosrc,E'\\r\\n',E'\\n'))<>e.old_hash");
    expect(finalCheck).toContain("p.lanname<>e.old_language");
    expect(finalCheck).toContain("p.proconfig IS DISTINCT FROM ARRAY['search_path=\"\"']::text[]");
    expect(finalCheck).toContain("RAISE EXCEPTION 'F1_ROLLBACK_RESTORED_FUNCTION_DRIFT:%'");
    for (const role of ["authenticated", "service_role", "anon"]) expect(finalCheck).toContain(`pg_catalog.has_function_privilege('${role}',p.oid,'EXECUTE')`);
    expect(finalCheck).toContain("a.grantee<>'postgres'::regrole");
    expect(normalize(rollback)).not.toMatch(/\bgrant\s+(?:execute|usage|select|all)\b/);
  });
});

const protectedF1Files = {
  "supabase/migrations/20261029035714_phase5_stage_f_project_deletion.sql": "d0b98e26fbeff434351d336400756ba4ca0884b2e6de75b80ae33b6cb55b46d8",
  "supabase/verification/phase5_stage_f_readonly.sql": "d73ea67c780b9e28f7fdf8dad4f5efde75c3b1c6ee53b1689900edfb11f3a0c1"
};
it.each(Object.entries(protectedF1Files))("does not modify protected F1 artifact %s", (file, digest) => {
  expect(createHash("sha256").update(read(file)).digest("hex")).toBe(digest);
});
