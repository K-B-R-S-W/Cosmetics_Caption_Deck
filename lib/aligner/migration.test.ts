import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationName = "20261116100000_phase6_runB_alignment_jobs.sql";
const migration = fs.readFileSync(
  path.resolve("supabase/migrations", migrationName),
  "utf8",
);
const rollback = fs.readFileSync(
  path.resolve("supabase/rollback/phase6_runB_alignment_jobs_rollback.sql"),
  "utf8",
);
const verification = fs.readFileSync(
  path.resolve("supabase/verification/phase6_runB_alignment_jobs_readonly.sql"),
  "utf8",
);

const withoutComments = (text: string) => text.replace(/--[^\n]*/g, " ");
const normalized = (text: string) => withoutComments(text).replace(/\s+/g, " ").toLowerCase();

describe("Run B alignment_jobs migration text", () => {
  it("is a single, unmistakeably unapplied forward migration", () => {
    const matches = fs.readdirSync("supabase/migrations").filter((name) =>
      name.endsWith("_runB_alignment_jobs.sql")
    );
    expect(matches).toEqual([migrationName]);
    expect(migration).toContain("NOT APPLIED by the coding agent");
    expect(normalized(migration)).toContain("begin;");
    expect(normalized(migration)).toContain("commit;");
  });

  it("creates the alignment ledger with the agreed columns and cascade chain", () => {
    const sql = normalized(migration);
    for (const column of [
      "transcription_job_id uuid not null unique",
      "project_id uuid not null",
      "owner_id uuid not null",
      "attempt_count integer",
      "attempt_token_hash text",
      "lease_expires_at timestamptz",
      "worker_id text",
      "model text",
      "audio_duration_seconds double precision",
      "word_snapshot jsonb",
      "result_words jsonb",
      "metrics jsonb",
      "failure_code text",
      "requested_at timestamptz",
      "claimed_at timestamptz",
      "completed_at timestamptz",
      "deadline_at timestamptz",
      "start_attempt_count integer",
      "start_last_attempt_at timestamptz",
      "updated_at timestamptz",
    ]) {
      expect(sql).toContain(column);
    }
    expect(sql).toContain("references public.transcription_jobs(id) on delete cascade");
    expect(sql).toContain("references public.projects(id) on delete cascade");
    expect(sql).toContain("references public.profiles(id) on delete cascade");
    expect(sql).not.toMatch(/\battempt_token\s+text/);
    expect(sql).toContain("attempt_token_hash ~ '^[0-9a-f]{64}$'");
  });

  it("enables RLS with no policies and no table grants", () => {
    const sql = normalized(migration);
    expect(sql).toContain("alter table public.alignment_jobs enable row level security");
    expect(sql).toContain(
      "revoke all on table public.alignment_jobs from public, anon, authenticated, service_role",
    );
    expect(sql).not.toContain("create policy");
    expect(sql).not.toMatch(/grant\s+(?:select|insert|update|delete|all)\s+on table public\.alignment_jobs/);
  });

  it("defines the six alignment functions and grants every one to service_role only", () => {
    const sql = normalized(migration);
    const functions = [
      "enqueue_alignment_job",
      "claim_alignment_job",
      "get_alignment_job_context",
      "complete_alignment_job",
      "fail_alignment_job",
      "get_alignment_status",
    ];
    for (const name of functions) {
      expect(sql).toContain(`function public.${name}`);
      expect(sql).toContain(`grant execute on function public.${name}`);
      expect(sql).toContain(`revoke all on function public.${name}`);
    }
    expect(sql.match(/security definer/g)?.length).toBeGreaterThanOrEqual(8);
    expect(sql.match(/set search_path = ''/g)?.length).toBeGreaterThanOrEqual(8);

    const grants = [...sql.matchAll(
      /grant execute on function public\.[a-z_]+\([^)]*\) to ([^;]+);/g,
    )];
    expect(grants.length).toBeGreaterThanOrEqual(8);
    for (const [, roles] of grants) {
      expect(roles.trim()).toBe("service_role");
    }
    expect(sql).not.toMatch(
      /grant execute on function public\.[a-z_]+\([^)]*\) to [^;]*\b(?:authenticated|anon|public)\b/,
    );
    expect(sql).toContain(
      "revoke all on function public.get_alignment_status(uuid, uuid) from public, anon, authenticated;",
    );
    expect(sql).toContain("for update of aj skip locked");
  });

  it("claims only queued or lease-expired rows and enforces deadline/attempt cap", () => {
    const sql = normalized(migration);
    expect(sql).toContain("aj.status = 'queued'");
    expect(sql).toContain("aj.status = 'claimed' and aj.lease_expires_at <= v_now");
    expect(sql).toContain("aj.deadline_at > v_now");
    expect(sql).toContain("p.deletion_requested_at is null");
    expect(sql).toContain("if v_attempt > 3 then");
    expect(sql).toContain("failure_code = 'alignment_failed'");
    expect(sql).toContain("start_attempt_count < 3");
    expect(sql).toContain("interval '60 seconds'");
  });

  it("writes cleanup columns but never result_document", () => {
    const sql = normalized(migration);
    expect(sql).toContain("cleanup_pending = true");
    expect(sql).toContain("cleanup_next_attempt_at = v_now");
    expect(sql).toContain("cleanup_claim_token = null");
    expect(sql).not.toMatch(/result_document\s*=/);
    expect(sql).not.toMatch(/insert\s+into\s+public\.projects|update\s+public\.projects/);
    expect(sql).not.toMatch(/storage\.objects/);
  });

  it("replaces both cleanup functions with alignment guards and expiry", () => {
    const sql = normalized(migration);
    expect(sql).toContain("create or replace function public.cleanup_expired_jobs");
    expect(sql).toContain("create or replace function public.claim_pending_storage_cleanup");
    expect(sql.match(/public\.alignment_jobs aj/g)?.length).toBeGreaterThanOrEqual(2);
    expect(sql).toContain("aj.status in ('queued','claimed')");
    expect(sql).toContain("clock_timestamp() < aj.deadline_at");
    expect(sql).toContain("set status = 'expired', completed_at = clock_timestamp()");
  });

  it("ships a rollback and a read-only verification query", () => {
    expect(normalized(rollback)).toContain("drop table if exists public.alignment_jobs");
    expect(normalized(rollback)).toContain("create or replace function public.cleanup_expired_jobs");
    expect(normalized(rollback)).toContain("create or replace function public.claim_pending_storage_cleanup");
    expect(verification).toContain("select jsonb_build_object");
    const statements = withoutComments(verification).match(/;/g) ?? [];
    expect(statements).toHaveLength(1);
    expect(withoutComments(verification)).not.toMatch(
      /\b(insert|update|delete|alter|drop|create|grant|revoke|truncate)\b/i,
    );
    expect(verification).not.toContain("decrypted_secret");
  });
});
