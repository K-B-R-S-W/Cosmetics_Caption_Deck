import fs from "node:fs";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

const name = "20261030054228_phase6_run3_provider_keys.sql";
const sql = fs.readFileSync(`supabase/migrations/${name}`, "utf8");
const rollback = fs.readFileSync("supabase/rollback/phase6_run3_provider_keys_rollback.sql", "utf8");
const old = fs.readFileSync("supabase/migrations/20261029035714_phase5_stage_f_project_deletion.sql", "utf8");
const verification = fs.readFileSync("supabase/verification/phase6_run3_readonly.sql", "utf8");
const lf = (text: string) => text.replace(/\r\n/g, "\n");
const normalized = (text: string) => text.replace(/--[^\n]*/g, "").replace(/\s+/g, " ").toLowerCase();
function definition(text: string, name: string) {
  const result = text.match(new RegExp(`CREATE (?:OR REPLACE )?FUNCTION public\\.${name}\\([\\s\\S]*?\\$\\$;`));
  expect(result).not.toBeNull(); return result![0];
}
describe("own-key additive SQL draft - no execution", () => {
  it("creates one forward transaction, replaces only cleanup, and never replaces shared reservation/completion RPCs", () => {
    expect(name > "20261029035714_phase5_stage_f_project_deletion.sql").toBe(true);
    expect(sql).toContain("NOT APPLIED"); expect(normalized(sql)).toMatch(/begin; set local lock_timeout = '5s';/);
    expect(sql).not.toMatch(/cron\.schedule|ALTER DEFAULT PRIVILEGES|UPDATE public\.transcription_reservation_config/i);
    expect([...sql.matchAll(/CREATE OR REPLACE FUNCTION public\.([a-z_]+)/g)].map(match => match[1])).toEqual(["cleanup_expired_jobs"]);
    expect(sql.match(/CREATE FUNCTION public\./g)).toHaveLength(3);
    expect(sql).toMatch(/COMMIT;\s*NOTIFY pgrst, 'reload schema';\s*$/);
  });
  it("uses a service-only RLS table with cascade, one key per account/provider, and no client policy", () => {
    expect(sql).toContain("user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE");
    expect(sql).toContain("PRIMARY KEY (user_id, provider)");
    expect(sql).toContain("ALTER TABLE public.provider_keys ENABLE ROW LEVEL SECURITY");
    expect(sql).toContain("REVOKE ALL ON TABLE public.provider_keys FROM PUBLIC, anon, authenticated");
    expect(sql).toContain("GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.provider_keys TO service_role");
    expect(sql).not.toMatch(/CREATE POLICY|GRANT[^;]+TO (anon|authenticated|PUBLIC)/i);
    for (const field of ["ciphertext", "iv", "auth_tag", "key_version", "last4", "created_at", "updated_at", "last_validated_at"]) expect(sql).toContain(field);
    expect(sql).toContain("CHECK (provider = 'gemini')"); expect(sql).toContain("CHECK (status IN ('active', 'rejected'))");
  });
  it("adds shared-default job mode and never stores a key in a job", () => {
    expect(sql).toContain("ADD COLUMN key_mode text NOT NULL DEFAULT 'shared'");
    expect(sql).toContain("CHECK (key_mode IN ('shared', 'own'))");
    expect(sql).not.toMatch(/ALTER TABLE public\.transcription_jobs ADD COLUMN (?:ciphertext|api_key|last4)/i);
  });
  it("keeps ownership, idempotency, rate, active, source and storage barriers in own reservation", () => {
    const own = definition(sql, "reserve_own_transcription_job");
    const shared = definition(old, "reserve_transcription_job");
    for (const anchor of ["PERFORM project_private.deletion_gate()", "p.id = p_user_id for update", "v_config.rate_limit_count", "insert into public.transcription_reservation_attempts", "'ACTIVE_JOB_EXISTS'", "v_capacity.reserved_bytes + v_config.audio_byte_ceiling", "v_config.active_upload_slot_seconds", "v_config.orphan_retention_seconds"]) {
      expect(own).toContain(anchor); expect(shared).toContain(anchor);
    }
    expect(own).toContain("v_existing.key_mode = 'own'"); expect(own).toContain("k.status='active' for share");
    const media = definition(sql, "reserve_own_transcription_media");
    expect(media).toContain("public.reserve_own_transcription_job(");
    expect(media).toContain("p_duration_seconds > 240.25"); expect(media).toContain("p_source_bytes > 150000000");
  });
  it("exempts own reservations and completions from shared quota without changing lifecycle invariants", () => {
    const own = definition(sql, "reserve_own_transcription_job");
    expect(own).not.toContain("daily_job_limit"); expect(own).not.toContain("daily_audio_byte_limit");
    expect(own).not.toContain("set reserved_count = reserved_count + 1");
    expect(own).toContain("insert into public.user_usage_daily (user_id, usage_date)");
    expect(own).toContain("key_mode, usage_reservation_released_at"); expect(own).toContain("'own', v_now");
    // Superseding an old SHARED reservation must still release its reservation.
    expect(own).toContain("if v_active.usage_reservation_released_at is null then");
    const complete = definition(sql, "complete_own_transcription_job");
    expect(complete).toContain("v_job.key_mode <> 'own'"); expect(complete).toContain("v_job.lease_owner is distinct from p_lease_owner");
    expect(complete).toContain("usage_completion_recorded_at = coalesce(usage_completion_recorded_at, v_now)");
    expect(complete).not.toContain("update public.user_usage_daily");
    expect(complete).toContain("cleanup_pending = true"); expect(complete).toContain("cleanup_claim_token = v_token");
  });
  it("revokes default function execution and grants only service execution", () => {
    for (const signature of ["reserve_own_transcription_job(uuid,uuid,bigint,uuid,text)", "reserve_own_transcription_media(uuid,uuid,bigint,uuid,text,bigint,text,double precision)", "complete_own_transcription_job(uuid,text,jsonb,jsonb)"]) {
      expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${signature} FROM PUBLIC, anon, authenticated`);
      expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${signature} TO service_role`);
    }
    expect(sql.match(/security definer\s+set search_path = '' SET lock_timeout = '5s'/g)).toHaveLength(4);
  });
  it("rollback refuses remaining own jobs/keys then removes only additive objects", () => {
    expect(rollback).toContain("OWN_KEY_ROLLBACK_JOBS_REMAIN"); expect(rollback).toContain("OWN_KEY_ROLLBACK_KEYS_REMAIN");
    for (const name of ["reserve_own_transcription_media", "reserve_own_transcription_job", "complete_own_transcription_job"]) expect(rollback).toContain(`DROP FUNCTION public.${name}(`);
    expect(rollback).toContain("ALTER TABLE public.transcription_jobs DROP COLUMN key_mode"); expect(rollback).toContain("DROP TABLE public.provider_keys");
    expect(normalized(rollback)).not.toMatch(/delete from|drop[^;]*cascade|drop function public\.(?:reserve_transcription|complete_transcription)/);
  });
  it("copies exact Phase 5F cleanup with only the released-at projection and guarded accounting change", () => {
    const previous = lf(definition(old, "cleanup_expired_jobs"));
    const current = lf(definition(sql, "cleanup_expired_jobs"));
    const usage = `    update public.user_usage_daily
    set reserved_count = greatest(0, reserved_count - 1),
        reserved_audio_bytes = greatest(0, reserved_audio_bytes - r.expected_audio_bytes),
        updated_at = clock_timestamp()
    where user_id = r.owner_id
      and usage_date = (r.created_at at time zone 'utc')::date;`;
    expect(previous.split(usage)).toHaveLength(2);
    const guarded = `    if r.usage_reservation_released_at is null then
${usage.split("\n").map(line => `  ${line}`).join("\n")}

      update public.transcription_jobs
      set usage_reservation_released_at = clock_timestamp()
      where id = r.id and usage_reservation_released_at is null;
    end if;`;
    expect(current).toBe(previous.replace("      tj.status\n", "      tj.status,\n      tj.usage_reservation_released_at\n").replace(usage, guarded));
    expect(current.split("if r.usage_reservation_released_at is null then")).toHaveLength(2);
    for (const text of [sql, rollback]) {
      expect(text).toContain("REVOKE ALL ON FUNCTION public.cleanup_expired_jobs(integer) FROM PUBLIC, anon, authenticated");
      expect(text).toContain("GRANT EXECUTE ON FUNCTION public.cleanup_expired_jobs(integer) TO service_role");
    }
  });
  it("finishes the own replay/conflict branch before requiring an active key for a new reservation", () => {
    const own = lf(definition(sql, "reserve_own_transcription_job"));
    const replayStart = own.indexOf("  if found then");
    const replayEnd = own.indexOf("    return next; return;\n  end if;", replayStart);
    const keyCheck = own.indexOf("  perform 1 from public.provider_keys");
    expect(replayStart).toBeGreaterThan(0); expect(replayEnd).toBeGreaterThan(replayStart);
    expect(keyCheck).toBeGreaterThan(replayEnd + "    return next; return;\n  end if;".length);
    expect(keyCheck).toBeLessThan(own.indexOf("  select c.* into strict v_config"));
    const replay = own.slice(replayStart, replayEnd);
    for (const anchor of ["v_existing.key_mode = 'own'", "outcome_code := 'RESERVED'", "replayed := true", "outcome_code := 'IDEMPOTENCY_CONFLICT'"]) expect(replay).toContain(anchor);
    expect(replay).not.toMatch(/provider_keys|OWN_KEY_UNAVAILABLE/);
    expect(own.match(/from public\.provider_keys/g)).toHaveLength(1);
    expect(own.slice(keyCheck)).toContain("if not found then outcome_code := 'OWN_KEY_UNAVAILABLE'; replayed := false; return next; return; end if;");
  });
  it("rollback restores the exact original cleanup after refusal checks and before any drop", () => {
    expect(lf(definition(rollback, "cleanup_expired_jobs"))).toBe(lf(definition(old, "cleanup_expired_jobs")));
    const restore = rollback.indexOf("CREATE OR REPLACE FUNCTION public.cleanup_expired_jobs(");
    expect(restore).toBeGreaterThan(rollback.indexOf("OWN_KEY_ROLLBACK_JOBS_REMAIN"));
    expect(restore).toBeGreaterThan(rollback.indexOf("OWN_KEY_ROLLBACK_KEYS_REMAIN"));
    expect(restore).toBeLessThan(rollback.indexOf("DROP FUNCTION"));
    expect(rollback.match(/CREATE OR REPLACE FUNCTION public\./g)).toHaveLength(1);
  });
  it("verification is a single read-only catalog/count query without mutation or application RPC calls", () => {
    const executable = verification.replace(/--[^\n]*/g, "").replace(/(?:E)?'(?:''|[^'])*'/g, "''");
    expect(executable.trim()).toMatch(/^WITH\b/);
    expect(executable.split(";").map(statement => statement.trim()).filter(Boolean)).toHaveLength(1);
    expect(executable).not.toMatch(/\b(?:insert|update|delete|merge|create|alter|drop|truncate|grant|revoke|do|call|execute|copy|set|notify|into|vacuum|refresh|begin|commit|rollback)\b/i);
    expect(executable).not.toMatch(/\bpublic\.[a-z_]+\s*\(/i);
    expect(verification).toContain("SELECT check_name, CASE WHEN passed IS TRUE THEN 'PASS' ELSE 'FAIL' END AS status, detail");
    expect(verification).not.toMatch(/ciphertext|auth_tag|last4|api_key/i);
  });
  it("verification checks RLS, all client ACLs, service grants, exact mode constraint, function settings and corrected cleanup hash", () => {
    for (const check of ["provider_keys_exists_rls", "provider_keys_zero_policies", "provider_keys_no_client_grants", "provider_keys_service_grants", "key_mode_column", "key_mode_check", "cleanup_released_at_guard", "no_own_jobs_before_enablement"]) expect(verification).toContain(`'${check}'`);
    for (const anchor of ["pg_catalog.pg_policy", "pg_catalog.aclexplode", "key_column_acl", "grantee = 0", "pg_catalog.has_any_column_privilege", "c.convalidated", "c.conkey = ARRAY[a.attnum]", "search_path=\"\"", "lock_timeout=5s", "a.grantee <> f.proowner", "a.is_grantable", "pg_catalog.has_function_privilege('service_role'", "to_jsonb(j)->>'key_mode' = 'own'"]) expect(verification).toContain(anchor);
    for (const privilege of ["SELECT", "INSERT", "UPDATE", "DELETE"]) expect(verification).toContain(`pg_catalog.has_table_privilege('service_role', t.oid, '${privilege}')`);
    for (const signature of ["reserve_own_transcription_job(uuid,uuid,bigint,uuid,text)", "reserve_own_transcription_media(uuid,uuid,bigint,uuid,text,bigint,text,double precision)", "complete_own_transcription_job(uuid,text,jsonb,jsonb)"]) expect(verification).toContain(`'public.${signature}'`);
    const body = lf(definition(sql, "cleanup_expired_jobs")).split("$$")[1];
    const hash = createHash("md5").update(body).digest("hex");
    expect(verification.match(new RegExp(hash, "g"))).toHaveLength(2);
    expect(verification).toContain("if r.usage_reservation_released_at is null then");
  });
});
