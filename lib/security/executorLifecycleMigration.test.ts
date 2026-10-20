import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { EXECUTOR_TIMING } from "@/lib/transcription/executorTiming";

const root = process.cwd();
const migrationsDirectory = path.resolve(root, "supabase/migrations");

function migrationSql(): string {
  const matches = fs
    .readdirSync(migrationsDirectory)
    .filter((name) => name.endsWith("_phase2_step7_executor_lifecycle.sql"));
  expect(matches).toHaveLength(1);
  return fs.readFileSync(path.join(migrationsDirectory, matches[0]), "utf8");
}

function normalize(source: string): string {
  return source.replace(/--.*$/gm, " ").replace(/\s+/g, " ").toLowerCase();
}

function latestFunctionSql(functionName: string): string {
  let latest = "";
  for (const name of fs.readdirSync(migrationsDirectory).sort()) {
    if (!name.endsWith(".sql")) continue;
    const source = fs.readFileSync(path.join(migrationsDirectory, name), "utf8");
    const marker = `create or replace function public.${functionName}`;
    const start = source.toLowerCase().lastIndexOf(marker);
    if (start < 0) continue;
    const end = source.indexOf("\n$$;", start);
    expect(end, `${name} must terminate ${functionName} with $$;`).toBeGreaterThan(start);
    latest = source.slice(start, end + 4);
  }
  expect(latest, `missing ${functionName}`).not.toBe("");
  return normalize(latest);
}

describe("Step 7 executor lifecycle migration", () => {
  it("stores a two-hour retry window and release-once markers", () => {
    const sql = normalize(migrationSql());
    expect(sql).toContain("add column if not exists retry_window_seconds integer not null default 7200");
    for (const column of [
      "retry_available_until",
      "usage_reservation_released_at",
      "usage_completion_recorded_at",
      "result_document",
      "result_metadata",
    ]) {
      expect(sql).toContain(`add column if not exists ${column}`);
    }
    expect(sql).toContain("usage_reservation_released_at = coalesce(usage_reservation_released_at, v_now)");
    expect(sql).toContain("usage_completion_recorded_at = coalesce(usage_completion_recorded_at, v_now)");
    expect(sql).toContain("greatest(0, reserved_count - 1)");
    expect(sql).toContain("greatest(0, reserved_audio_bytes - v_job.expected_audio_bytes)");
  });

  it("keeps the latest lease recovery's three required behaviors", () => {
    const recovery = latestFunctionSql("recover_stale_leases()");
    expect(recovery).toContain("delete from public.transcription_reservation_attempts");
    expect(recovery).toContain("attempted_at < v_now - interval '1 day'");
    expect(recovery).toContain("tj.status = 'processing'");
    expect(recovery).toContain("tj.lease_expiry < v_now");
    expect(recovery).toContain("cleanup_pending = audio_path is not null");
    expect(recovery).toContain("tj.status in ('reserved', 'uploading')");
    expect(recovery).toContain("tj.upload_deadline_at");
    expect(recovery).toContain("c.active_upload_slot_seconds");
    expect(recovery).toContain("set status = 'expired'");
    expect(recovery).not.toContain("interval '1 hour'");
  });

  it("ends older retry eligibility when a new reservation is made", () => {
    const reservation = latestFunctionSql("reserve_transcription_job(");
    const retryExpiry = reservation.indexOf("set retry_available_until = null");
    const newJob = reservation.indexOf("insert into public.transcription_jobs");
    expect(retryExpiry).toBeGreaterThan(0);
    expect(newJob).toBeGreaterThan(retryExpiry);
    expect(reservation).toContain("status in ('failed', 'timed_out')");
    expect(reservation).toContain("cleanup_next_attempt_at = v_now");
  });

  it("serializes retry against reservations and maps unique races safely", () => {
    const retry = latestFunctionSql("retry_transcription_job(");
    expect(retry).toContain("from public.profiles as p where p.id = p_user_id for update");
    expect(retry).toContain("outcome_code := 'retry_not_available'");
    expect(retry).toContain("exception when unique_violation then");
    expect(retry).toContain("attempt_count = 2");
  });

  it("maps initial-claim uniqueness races and keeps every lease on the shared duration", () => {
    const claim = latestFunctionSql("claim_transcription_job(");
    expect(claim).toContain("exception when unique_violation then");
    expect(claim).toContain("outcome_code := 'job_not_ready'");

    const leaseIntervals = [
      ...migrationSql().matchAll(
        /\b(?:lease_expiry|claimed_lease_expiry)\s*(?:=|:=)\s*v_now\s*\+\s*make_interval\(secs\s*=>\s*(\d+)\)/gi,
      ),
    ].map((match) => Number(match[1]));
    expect(leaseIntervals).toHaveLength(4);
    expect(leaseIntervals.every(
      (seconds) => seconds === EXECUTOR_TIMING.leaseSeconds,
    )).toBe(true);
  });

  it("makes every privileged mutation RPC postgres-owned and service-role-only", () => {
    const sql = normalize(migrationSql());
    const signatures = [
      "claim_transcription_job(uuid, uuid, text)",
      "retry_transcription_job(uuid, uuid, text)",
      "complete_transcription_job(uuid, text, jsonb, jsonb)",
      "fail_transcription_job(uuid, text, text)",
      "recover_stale_leases()",
    ];
    for (const signature of signatures) {
      expect(sql).toContain(`alter function public.${signature} owner to postgres;`);
      expect(sql).toContain(
        `revoke all on function public.${signature} from public, anon, authenticated;`,
      );
      expect(sql).toContain(`grant execute on function public.${signature} to service_role;`);
    }
    for (const name of [
      "claim_transcription_job",
      "retry_transcription_job",
      "complete_transcription_job",
      "fail_transcription_job",
      "recover_stale_leases",
    ]) {
      expect(latestFunctionSql(`${name}(`)).toContain("set search_path = ''");
    }
  });

  it("only reads Storage metadata", () => {
    const sql = normalize(migrationSql());
    expect(sql).toContain("from storage.objects as so");
    expect(sql).not.toMatch(/(?:insert\s+into|update|delete\s+from)\s+storage\.(?:objects|buckets)/);
  });

  it("keeps Step 7 verification read-only and secret-free", () => {
    const source = fs.readFileSync(
      path.resolve(root, "supabase/verification/step7_readonly.sql"),
      "utf8",
    );
    const withoutComments = source.replace(/--.*$/gm, " ");
    const withoutStrings = withoutComments.replace(/'(?:''|[^'])*'/g, "''");
    expect((withoutComments.match(/;/g) ?? [])).toHaveLength(1);
    expect(withoutStrings).not.toMatch(
      /\b(?:insert|update|delete|alter|drop|create|grant|revoke|truncate)\b/i,
    );
    expect(source).not.toMatch(/decrypted_secret/i);
    expect(source).not.toMatch(/jsonb_build_object\([^)]*audio_path/is);
  });

  it("documents the quota transitions and Step 9 result move", () => {
    const readme = fs.readFileSync(path.resolve(root, "supabase/README.md"), "utf8");
    for (const transition of [
      "Initial claim",
      "Initial completion",
      "Initial failure",
      "Initial lease timeout",
      "Retry claim",
      "Retry completion",
      "Retry failure or timeout",
      "Retry-window expiry",
      "New reservation supersedes",
      "Storage deletion confirmed",
    ]) {
      expect(readme).toContain(transition);
    }
    expect(readme).toContain("Step 9 will");
  });
});
