import fs from "node:fs";
import { expect, it } from "vitest";
// Static security/transaction contracts, not a claim of executed PostgreSQL.
const sql = fs.readFileSync("supabase/migrations/20261026070409_phase4_stage_a_hardening.sql","utf8").replace(/--.*$/gm, "").replace(/\s+/g," ").toLowerCase();
it("serializes capacity takers before counting and expires slots", () => {
  const acquire = sql.slice(sql.indexOf("create or replace function public.acquire_transcription_slot"),sql.indexOf("create or replace function public.release_transcription_slot"));
  expect(acquire.indexOf("for update")).toBeLessThan(acquire.indexOf("select count(*)"));
  expect(acquire).toContain("delete from public.transcription_execution_slots where lease_expiry <= clock_timestamp()");
  expect(sql).toContain("concurrency_limit integer not null default 4");
  expect(sql).toContain("new.status <> 'processing'");
  expect(sql).toContain("delete from public.transcription_execution_slots where job_id=new.id");
});
it("keeps cancellation terminal, usage release idempotent and cleanup durable", () => {
  expect(sql).toContain("if j.status not in ('reserved','uploading','queued','processing') then return j.status");
  expect(sql).toContain("if j.usage_reservation_released_at is null then");
  expect(sql).toContain("cleanup_pending=audio_path is not null");
  expect(sql).toContain("greatest(t,j.upload_deadline_at)");
  expect(sql).toContain("if v_job.status <> 'processing' or v_job.lease_owner is distinct from p_lease_owner or v_job.lease_expiry <= v_now then");
});
it("enables RLS and revokes public access on every new table and RPC", () => {
  for (const table of ["transcription_execution_config","transcription_execution_slots"]) {
    expect(sql).toContain(`alter table public.${table} enable row level security`);
    expect(sql).toContain(`revoke all on public.${table} from public, anon, authenticated`);
  }
  const functions = [...sql.matchAll(/create or replace function public\.(\w+)\(/g)].map((match) => match[1]);
  for (const name of functions) {
    const start = sql.indexOf(`create or replace function public.${name}(`);
    expect(sql.slice(start,sql.indexOf("as $$",start))).toContain("security definer set search_path = ''");
  }
  for (const name of ["reserve_transcription_media","acquire_transcription_slot","release_transcription_slot","set_transcription_progress","cancel_transcription_job","reject_transcription_upload"]) {
    expect(sql).toMatch(new RegExp(`revoke all on function public\\.${name}\\([^;]+from public,anon,authenticated`));
    expect(sql).toMatch(new RegExp(`grant execute on function public\\.${name}\\([^;]+to service_role`));
  }
});
