import fs from "node:fs";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

const filename = "20261029035714_phase5_stage_f_project_deletion.sql";
const source = fs.readFileSync(`supabase/migrations/${filename}`, "utf8");
const verification = fs.readFileSync("supabase/verification/phase5_stage_f_readonly.sql", "utf8");
const uncomment = (text: string) => text.replace(/--[^\n]*/g, "");
const normalized = (text: string) => uncomment(text).replace(/\s+/g, " ").toLowerCase();
const md5 = (text: string) => createHash("md5").update(text.replace(/\r\n/g, "\n")).digest("hex");
type Definition = { name: string; signature: string; header: string; body: string };
function definitions(text: string): Definition[] {
  return [...text.matchAll(/CREATE OR REPLACE FUNCTION\s+([\w.]+)\s*\((.*?)\)(.*?)\bAS\s+(\$\w*\$)(.*?)\4\s*;/gis)].map((m) => ({
    name: m[1],
    signature: `${m[1]}(${m[2].split(",").filter((arg) => arg.trim()).map((arg) => arg.trim().split(/\s+/).slice(1).join(" ").replace(/\s+default\s+.*/i, "").toLowerCase().replace(/timestamptz/g, "timestamp with time zone")).join(",")})`,
    header: m[3], body: m[5],
  }));
}
const functions = definitions(source);
function body(name: string) {
  const matches = functions.filter((f) => f.name === name);
  expect(matches).toHaveLength(1);
  return normalized(matches[0].body);
}
const replaced = [
  "project_private.create_owned_project", "project_private.rename_owned_project",
  "project_private.duplicate_owned_project", "project_private.save_owned_project",
  "project_private.save_owned_project_v2", "public.reserve_transcription_job",
  "public.reserve_transcription_media", "public.claim_transcription_job",
  "public.retry_transcription_job", "public.complete_transcription_job",
  "public.fail_transcription_job", "public.acquire_transcription_slot",
  "public.release_transcription_slot", "public.set_transcription_progress",
  "public.cancel_transcription_job", "public.reject_transcription_upload",
  "public.cleanup_expired_jobs", "public.claim_pending_storage_cleanup",
  "public.mark_storage_cleanup_succeeded", "public.mark_storage_cleanup_failed",
  "public.recover_stale_leases",
] as const;
const preflight = source.match(/DO \$preflight\$([\s\S]*?)\$preflight\$;/)![1];
const expectedRows = [...preflight.matchAll(/\('([^']+)',(true|false),(true|false),(true|false),(true|false),ARRAY\[([^\]]+)\]::text\[\]\)/g)];

describe("Stage 5F F1 deletion SQL contracts - no SQL execution", () => {
  it("has one forward migration, a bounded transaction and no pruning/infrastructure", () => {
    expect(fs.readdirSync("supabase/migrations").filter((name) => name.endsWith("_phase5_stage_f_project_deletion.sql"))).toEqual([filename]);
    expect(filename > "20261028100001_phase5_stage_e_source_identity.sql").toBe(true);
    expect(source).toContain("NOT APPLIED");
    expect(normalized(source)).toMatch(/begin; set local lock_timeout = '5s';/);
    expect(source).toMatch(/COMMIT;\s*NOTIFY pgrst, 'reload schema';\s*$/);
    expect(normalized(source)).not.toMatch(/cron\.schedule|alter default privileges|on all functions|delete from (?:public\.)?(?:user_usage_daily|cleanup_run_history)|delete from project_private\.project_deletions|(?:delete from|update|insert into) storage\./);
  });
  it("has a content-free, non-cascading, RLS-enabled private ledger and nullable lifecycle", () => {
    const table = source.match(/CREATE TABLE IF NOT EXISTS project_private\.project_deletions \(([\s\S]*?)\n\);/)![1];
    expect(table).not.toMatch(/title|document|fingerprint|path|cookie|token|REFERENCES/i);
    for (const field of ["owner_id", "project_id", "request_revision", "requested_at", "purge_after", "reconciled_at", "deleted_at", "purged_at", "job_count", "failure_count", "failure_code"]) expect(table).toContain(field);
    expect(table).toContain(") IS TRUE)");
    expect(source).toContain("ALTER TABLE project_private.project_deletions ENABLE ROW LEVEL SECURITY");
    expect(source).toContain("REVOKE ALL ON TABLE project_private.project_deletions FROM PUBLIC, anon, authenticated, service_role");
    expect(normalized(source)).not.toMatch(/grant\s+(?:select|insert|update|delete|all|usage)\b/);
    for (const column of ["deletion_requested_at", "deleted_at", "purge_after"]) expect(source).toContain(`ADD COLUMN IF NOT EXISTS ${column} timestamptz`);
    expect(source).toContain("PROJECT_F1_LIFECYCLE_CONSTRAINT_DRIFT");
    expect(source).toContain("PROJECT_F1_TABLE_DRIFT");
  });
  it("uses exact owner helper/wrapper signatures and independent auth checks", () => {
    for (const [name, args] of [["delete_owned_project", "uuid,integer"], ["project_deletion_status", "uuid"]]) {
      for (const schema of ["public", "project_private"]) {
        const signature = `${schema}.${name}(${args})`;
        expect(source).toContain(`REVOKE ALL ON FUNCTION ${signature} FROM PUBLIC, anon, authenticated, service_role;`);
        expect(source).toContain(`GRANT EXECUTE ON FUNCTION ${signature} TO authenticated;`);
        const fn = functions.find((f) => f.signature === signature)!;
        expect(normalized(fn.header)).toContain(schema === "public" ? "security invoker" : "security definer");
      }
      if (name === "delete_owned_project") {
        expect(body(`project_private.${name}`)).toContain("owner_uid uuid := auth.uid()");
        expect(body(`project_private.${name}`)).toContain("if owner_uid is null then raise exception 'project_not_found'");
      } else {
        expect(body(`project_private.${name}`)).toContain("if auth.uid() is null then raise exception 'project_not_found'");
      }
      expect(body(`project_private.${name}`)).toContain("owner_id=auth.uid()");
    }
  });
  it("keeps service access on public trusted wrappers, private implementations postgres-only", () => {
    for (const signature of ["purge_deleted_projects(uuid[],timestamp with time zone,integer)", "project_deletion_ops()"]) {
      expect(source).toContain(`GRANT EXECUTE ON FUNCTION public.${signature} TO service_role;`);
      expect(source).toContain(`REVOKE ALL ON FUNCTION project_private.${signature} FROM PUBLIC, anon, authenticated, service_role;`);
      expect(source).not.toContain(`GRANT EXECUTE ON FUNCTION project_private.${signature}`);
      expect(normalized(functions.find((f) => f.signature === `public.${signature}`)!.header)).toContain("security definer");
    }
    expect(source).not.toMatch(/GRANT EXECUTE ON FUNCTION project_private\.[^;]+ TO service_role/);
    for (const fn of functions) expect(normalized(fn.header)).toContain("set search_path = ''");
  });
  it("scrubs every content field, fences jobs and never refunds completed usage", () => {
    const request = body("project_private.delete_owned_project");
    for (const field of ["caption_document='{}'::jsonb", "document_schema_version=null", "source_metadata='{}'::jsonb", "source_fingerprint=null", "title='deleted project'", "result_document=null", "result_metadata=null", "retry_available_until=null", "lease_owner=null", "lease_expiry=null"]) expect(request).toContain(field);
    expect(request).toContain("then 'cancelled'");
    expect(request).toContain("where x.id=j.id and x.owner_id=auth.uid() and x.project_id=p_project_id");
    expect(request).toContain("usage_reservation_released_at is null");
    expect(request).toContain("u.reserved_count>=1 and u.reserved_audio_bytes>=j.expected_audio_bytes");
    expect(request).toContain("project_delete_usage_drift");
    expect(request).not.toMatch(/completed_count\s*=|completed_audio_bytes\s*=|delete from public\.user_usage_daily/);
  });
  it("does ownership before revision checks and supports own-receipt lost acknowledgements", () => {
    const request = body("project_private.delete_owned_project");
    expect(request.indexOf("x.owner_id=auth.uid() and x.deletion_requested_at is null for update")).toBeLessThan(request.indexOf("p.version<>p_expected_revision"));
    expect(request.indexOf("if found then")).toBeLessThan(request.indexOf("p.version<>p_expected_revision"));
    expect(request).toContain("receipt.request_revision+1");
    expect(request).toContain("p.version=2147483647");
    expect(request).toContain("project_delete_owner_drift");
  });
  it("uses one explicit unproven capability margin, covers all issued job states and re-arms cleared paths", () => {
    expect(body("project_private.deletion_capability_margin_seconds")).toContain("select 300;");
    const request = body("project_private.delete_owned_project");
    expect(request).toContain("max(x.upload_deadline_at)");
    expect(request).toContain("when count(*)=0 then t");
    expect(request).toContain("t+pg_catalog.make_interval(secs=>upload_window)");
    expect(request).toContain("audio_path=coalesce(x.audio_path,owner_uid::text");
    expect(request).toContain("cleanup_pending=true");
    expect(request).toContain("cleanup_next_attempt_at=greatest(barrier");
    expect(body("public.claim_pending_storage_cleanup")).toContain("p.purge_after>pg_catalog.clock_timestamp()");
    expect(body("public.mark_storage_cleanup_succeeded")).toContain("then return false");
    expect(source).toContain("F2/runtime gate");
  });
  it.each(replaced)("takes the transaction gate before row locks in %s", (name) => {
    const text = body(name);
    expect(text.match(/\bbegin\s+([^;]+);/)![1]).toBe("perform project_private.deletion_gate()");
    expect(text.indexOf("deletion_gate()")).toBeLessThan(text.indexOf("for update") < 0 ? text.length : text.indexOf("for update"));
    expect(normalized(functions.find((f) => f.name === name)!.header)).toContain("set lock_timeout = '5s'");
  });
  it("fences early replay and every admission/result boundary", () => {
    const reserve = body("public.reserve_transcription_job");
    expect(reserve.indexOf("p.deletion_requested_at is null")).toBeLessThan(reserve.indexOf("select tj.* into v_existing"));
    for (const name of ["project_private.rename_owned_project", "project_private.duplicate_owned_project", "project_private.save_owned_project", "project_private.save_owned_project_v2", "public.claim_transcription_job", "public.retry_transcription_job", "public.complete_transcription_job", "public.fail_transcription_job", "public.acquire_transcription_slot", "public.set_transcription_progress"]) expect(body(name)).toContain("deletion_requested_at is null");
    for (const name of ["public.complete_transcription_job", "public.fail_transcription_job"]) expect(body(name).indexOf("deletion_requested_at is null")).toBeLessThan(body(name).indexOf("if v_job.status"));
    for (const name of ["project_private.create_owned_project", "project_private.duplicate_owned_project"]) {
      const count = body(name).match(/\(select (?:pg_catalog\.)?count\(\*\) from public\.projects[^)]+\)/)![0];
      expect(count).toContain("owner_id"); expect(count).not.toContain("deletion_requested_at");
      expect(body(name)).toContain("5371");
    }
  });
  it("blocks direct resurrection, raw project/job deletes and account cascades without caller flags", () => {
    expect(body("project_private.guard_project_deletion")).toContain("project_delete_requires_verified_purge");
    const job = body("project_private.guard_job_deletion");
    for (const guard of ["old.cleanup_pending", "old.audio_path is not null", "old.usage_reservation_released_at is null", "old.storage_budget_released_at is null", "old.usage_completion_recorded_at is null", "new.project_id is distinct from old.project_id"]) expect(job).toContain(guard);
    expect(body("project_private.guard_account_deletion")).toContain("project_account_delete_requires_purge");
    expect(body("project_private.guard_account_deletion")).toContain("d.state<>'purged'");
    expect(source).toContain("BEFORE DELETE ON public.profiles");
    expect(normalized(source)).not.toMatch(/current_setting\([^)]*(?:purge|bypass)|set_config\([^)]*(?:purge|bypass)/);
  });
  it("purges only after every invariant and explicit post-barrier worker attestation", () => {
    const purge = body("project_private.purge_deleted_projects");
    for (const guard of ["pg_catalog.cardinality(p_project_ids) not between 1 and 100", "p_batch_size not between 1 and 100", "order by x.owner_id,x.project_id limit p_batch_size for update skip locked", "p_storage_reconciled_at<d.purge_after", "j.cleanup_claim_token is not null", "j.cleanup_claimed_until is not null", "j.audio_path is not null", "j.cleanup_pending", "j.usage_reservation_released_at is null", "j.storage_budget_released_at is null", "j.usage_completion_recorded_at is null", "public.transcription_execution_slots", "storage.objects", "d.job_count"]) expect(purge).toContain(guard);
    expect(purge.indexOf("invariant_blocked")).toBeLessThan(purge.indexOf("delete from public.transcription_jobs"));
    expect(purge).toContain("return next; continue;");
    expect(purge).toContain("d.state='purged'");
    expect(purge).toContain("reconciled_at=p_storage_reconciled_at");
  });
  it("keeps ops read-only, bounded and content-free, with lifecycle RLS", () => {
    const ops = body("project_private.project_deletion_ops");
    expect(ops).not.toMatch(/\b(?:insert|update|delete|alter)\b|caption|fingerprint|cookie|token|audio_path/);
    for (const key of ["over_two_hours", "over_24_hours", "overdue_barrier", "blocked", "missing_project", "limit 100"]) expect(ops).toContain(key);
    expect(source).toContain('ALTER POLICY "Users can view their own projects"');
    expect(source).toContain("USING ((SELECT auth.uid())=owner_id AND deletion_requested_at IS NULL)");
    expect(source).toContain('ALTER POLICY "Users can view their own transcription jobs"');
  });
  it("has complete exact old/new preflight hashes and final hashes computed from body bytes", () => {
    expect(expectedRows).toHaveLength(40);
    const required = expectedRows.filter((row) => row[2] === "true");
    expect(required).toHaveLength(26);
    for (const fn of functions) {
      const row = expectedRows.find((row) => row[1] === fn.signature)!;
      expect(row).toBeDefined();
      expect(row[6]).toContain(md5(fn.body));
      expect(verification).toContain(`'${md5(fn.body)}'`);
      expect(source.match(/DO \$final_functions\$([\s\S]*?)\$final_functions\$;/)![1]).toContain(md5(fn.body));
    }
    expect(preflight).toContain("pg_catalog.md5(pg_catalog.replace(p.prosrc,E'\\r\\n',E'\\n'))");
    for (const drift of ["FUNCTION_DRIFT", "DIRECT_WRITE_DRIFT", "COLUMN_DRIFT", "POLICY_DRIFT", "PRIVATE_EXECUTE_DRIFT", "TABLE_DRIFT"]) expect(preflight).toContain(drift);
    for (const fn of functions) expect(uncomment(fn.body)).not.toMatch(/\b(?:IF|ELSIF|WHILE)\b(?:(?!\bTHEN\b|\bLOOP\b|;)[\s\S])*\bCASE\b/i);
  });
  it.each([
    ["public", "postgres", true, true], ["project_private", "postgres", false, true],
    ["public", "authenticated", true, true], ["project_private", "authenticated", false, false],
    ["public", "service_role", false, true], ["project_private", "service_role", true, false],
    ["public", "anon", true, false], ["project_private", "anon", false, false],
    ["public", "PUBLIC", true, false], ["project_private", "PUBLIC", true, false],
    ["public", "other_role", true, false],
  ] as const)("executor contract %s/%s authenticated=%s permits=%s", (schema, role, auth, permitted) => {
    for (const sql of [preflight, verification]) {
      expect(sql).toContain("a.grantee<>'postgres'::regrole");
      const match = sql.match(/a\.grantee='([^']+)'::regrole AND p\.pronamespace='([^']+)'::regnamespace/)!;
      expect(match?.slice(1)).toEqual(["service_role", "public"]);
      expect(sql).toContain("a.grantee='authenticated'::regrole AND e.authenticated_execute");
      expect(role === "postgres" || (role === "authenticated" && auth) || (role === match[1] && schema === match[2])).toBe(permitted);
    }
  });
  it("provides one SELECT-only verification result covering every safety surface", () => {
    expect(uncomment(verification).match(/;/g)).toHaveLength(1);
    expect(uncomment(verification)).not.toMatch(/\b(?:CREATE|ALTER|GRANT|REVOKE|INSERT|UPDATE|DELETE|DO)\s+(?:TABLE|FUNCTION|public\.|project_private\.|\$)/i);
    for (const key of ["functions_pass", "function_bodies_hash_list", "unexpected_private_execute", "private_tables_pass", "direct_writes_denied", "constraints_validated", "triggers_pass", "read_policies_pass", "indexes_ready", "lifecycle_anomalies", "job_anomalies", "exposed_schemas", "runtime_proof"]) expect(verification).toContain(`'${key}'`);
    expect(verification).toContain("p.pronamespace<>'project_private'::regnamespace");
    expect(verification).not.toMatch(/SELECT\s+\*\s+FROM public\.(?:projects|transcription_jobs)/i);
  });
  // Historical source digests appended below are independent frozen anchors.
});

const historicalMigrations = {
  "supabase/migrations/20261003000000_phase2_schema.sql": "99fa43949e52287fc19c391c0a9467876684ed5fc68e63b7edc2a951f359e61a",
  "supabase/migrations/20261003000001_cron_and_recovery.sql": "7ae7a892830ea1c9a8e1732e0820f298937d455869fa6be56be1d3e97b57e51a",
  "supabase/migrations/20261003000002_harden_security_and_cleanup.sql": "836ab2dd6c630bd18ae8fafd5c5c85efdddd967c0674fbbbf95f7c734aad4df1",
  "supabase/migrations/20261003000003_fix_cleanup_idempotency.sql": "980a26d6fd31cc21338166234df9fad502dfe1c81f440f1f4b8f31a89d19de8d",
  "supabase/migrations/20261003000004_recover_stale_leases_forced_failure.sql": "55b10f8ac966198e0d7b72f83e36450d42009f5375cbff994d80f06dbcc38d78",
  "supabase/migrations/20261003000005_fix_edge_cleanup_and_clock_timestamps.sql": "1aeb747d41e602982bae3a3d55d79478c8a651a1fd4149f7a82a63dff8770cc5",
  "supabase/migrations/20261003000006_remove_spike_test_hooks.sql": "eaa4de1b5967924c8c03c7172c2f387f126fef4247657467b7251ba5245de422",
  "supabase/migrations/20261014080709_harden_profile_insert.sql": "9bb349f5484b7a23d6053d8328d129af6796fe93d630071dd137f71cb0c0c9dd",
  "supabase/migrations/20261014082501_make_storage_cleanup_retryable.sql": "6b09d8b54ff279246059ead1d351d4d82eac779dc26bca0ec9f2b581ef736dc6",
  "supabase/migrations/20261015064700_phase2_step6_atomic_reservation.sql": "0e2641be78e5cbc10b1b685b9cdcda7a89010958e5e242c4b3d79ac3f4c2259e",
  "supabase/migrations/20261015074848_phase2_step7_executor_lifecycle.sql": "d12250587b8067965e58339e8cdcf2324c0d37f2b77a4e219fff1255ef7bff7e",
  "supabase/migrations/20261021044251_phase3_caption_presets_hardening.sql": "8c720722f78ec40ed82c8fb62a2b4014aac6902d4b712d0217bb26a1bbf81c17",
  "supabase/migrations/20261026070409_phase4_stage_a_hardening.sql": "7d89fa3e320af8292dd58c1a44c3f5213428d6e6f042a290842938f300c9bcb0",
  "supabase/migrations/20261027052751_phase5_stage_a_foundations.sql": "9f43849f24d591d10b37ad48834b77e7566ad1467dc71298ac2c43ae235d7777",
  "supabase/migrations/20261027113758_phase5_stage_c_project_mutations.sql": "8f9877ab052c2262aabaf36f37fd3ab3fb0f42c8592752c3e0f23b8b0738196b",
  "supabase/migrations/20261028002144_phase5_stage_d_project_save.sql": "b1a07986b853915dc41740392a118e8f5d90e14d40fb13511ed96035d2299d28",
  "supabase/migrations/20261028100000_phase5_stage_d_project_duplicate.sql": "7522a567eeebe45e8acf316de5548a46bac6a71dc660500b9fc3c41dab000ca0",
  "supabase/migrations/20261028100001_phase5_stage_e_source_identity.sql": "4740f2c35cd122f92de56ac36b1fa1c32e5d9ba1247cace756795dfbaa06fd71"
};
it.each(Object.entries(historicalMigrations))("preserves historical migration %s", (path, digest) => {
  expect(createHash("sha256").update(fs.readFileSync(path, "utf8").replace(/\r\n/g, "\n")).digest("hex")).toBe(digest);
});
