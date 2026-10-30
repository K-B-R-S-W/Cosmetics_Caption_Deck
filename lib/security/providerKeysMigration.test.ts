import fs from "node:fs";
import { describe, expect, it } from "vitest";

const name = "20261030054228_phase6_run3_provider_keys.sql";
const sql = fs.readFileSync(`supabase/migrations/${name}`, "utf8");
const rollback = fs.readFileSync("supabase/rollback/phase6_run3_provider_keys_rollback.sql", "utf8");
const old = fs.readFileSync("supabase/migrations/20261029035714_phase5_stage_f_project_deletion.sql", "utf8");
const normalized = (text: string) => text.replace(/--[^\n]*/g, "").replace(/\s+/g, " ").toLowerCase();
function definition(text: string, name: string) {
  const result = text.match(new RegExp(`CREATE (?:OR REPLACE )?FUNCTION public\\.${name}\\([\\s\\S]*?\\$\\$;`));
  expect(result).not.toBeNull(); return result![0];
}
describe("own-key additive SQL draft - no execution", () => {
  it("creates one forward transaction and never replaces shared RPCs or applies infrastructure", () => {
    expect(name > "20261029035714_phase5_stage_f_project_deletion.sql").toBe(true);
    expect(sql).toContain("NOT APPLIED"); expect(normalized(sql)).toMatch(/begin; set local lock_timeout = '5s';/);
    expect(sql).not.toMatch(/CREATE OR REPLACE FUNCTION|cron\.schedule|ALTER DEFAULT PRIVILEGES|UPDATE public\.transcription_reservation_config/i);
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
    expect(sql.match(/security definer\s+set search_path = '' SET lock_timeout = '5s'/g)).toHaveLength(3);
  });
  it("rollback refuses remaining own jobs/keys then removes only additive objects", () => {
    expect(rollback).toContain("OWN_KEY_ROLLBACK_JOBS_REMAIN"); expect(rollback).toContain("OWN_KEY_ROLLBACK_KEYS_REMAIN");
    for (const name of ["reserve_own_transcription_media", "reserve_own_transcription_job", "complete_own_transcription_job"]) expect(rollback).toContain(`DROP FUNCTION public.${name}(`);
    expect(rollback).toContain("ALTER TABLE public.transcription_jobs DROP COLUMN key_mode"); expect(rollback).toContain("DROP TABLE public.provider_keys");
    expect(normalized(rollback)).not.toMatch(/delete from|drop[^;]*cascade|drop function public\.(?:reserve_transcription|complete_transcription)/);
  });
});
