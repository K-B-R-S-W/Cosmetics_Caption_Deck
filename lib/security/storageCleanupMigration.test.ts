import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationsDirectory = path.resolve(process.cwd(), "supabase/migrations");

function migrationSql(): string {
  const matches = fs
    .readdirSync(migrationsDirectory)
    .filter((name) => name.endsWith("_make_storage_cleanup_retryable.sql"));
  expect(matches).toHaveLength(1);
  return fs.readFileSync(path.join(migrationsDirectory, matches[0]), "utf8");
}

function normalizedSql(): string {
  return migrationSql().replace(/--.*$/gm, " ").replace(/\s+/g, " ").toLowerCase();
}

describe("retryable Storage cleanup migration", () => {
  it("adds durable retry, alert, and claim state", () => {
    const sql = normalizedSql();
    for (const column of [
      "cleanup_pending",
      "cleanup_attempt_count",
      "cleanup_last_error_code",
      "cleanup_next_attempt_at",
      "cleanup_operator_alert",
      "cleanup_claim_token",
      "cleanup_claimed_until",
    ]) {
      expect(sql).toContain(`add column if not exists ${column}`);
    }
    expect(sql).toContain("cleanup_attempt_count + 1 >= 5");
    expect(sql).toContain("least( 3600,");
  });

  it("claims work with SKIP LOCKED and a durable claim token", () => {
    const sql = normalizedSql();
    expect(sql).toContain("for update skip locked");
    expect(sql).toContain("set cleanup_claim_token = gen_random_uuid()");
    expect(sql).toContain("cleanup_claimed_until = clock_timestamp()");
  });

  it("uses a fixed empty search path on every cleanup mutation function", () => {
    const sql = normalizedSql();
    for (const functionName of [
      "cleanup_expired_jobs",
      "claim_pending_storage_cleanup",
      "mark_storage_cleanup_succeeded",
      "mark_storage_cleanup_failed",
    ]) {
      const start = sql.indexOf(`create or replace function public.${functionName}`);
      expect(start).toBeGreaterThanOrEqual(0);
      expect(sql.slice(start, start + 700)).toContain("set search_path = ''");
    }
  });

  it("revokes client execution and grants service_role only", () => {
    const sql = normalizedSql();
    for (const signature of [
      "cleanup_expired_jobs(integer)",
      "claim_pending_storage_cleanup(integer, integer)",
      "mark_storage_cleanup_succeeded(uuid, uuid)",
      "mark_storage_cleanup_failed(uuid, uuid, text)",
    ]) {
      expect(sql).toContain(
        `revoke all on function public.${signature} from public, anon, authenticated;`,
      );
      expect(sql).toContain(
        `grant execute on function public.${signature} to service_role;`,
      );
    }
  });

  it("does not update job status in success or failure retry mutations", () => {
    const sql = normalizedSql();
    const successStart = sql.indexOf(
      "create or replace function public.mark_storage_cleanup_succeeded",
    );
    const failureStart = sql.indexOf(
      "create or replace function public.mark_storage_cleanup_failed",
    );
    const ownerStatements = sql.indexOf(
      "alter function public.cleanup_expired_jobs(integer) owner",
    );

    expect(sql.slice(successStart, failureStart)).not.toMatch(/set status\s*=/);
    expect(sql.slice(failureStart, ownerStatements)).not.toMatch(/set status\s*=/);
  });

  it("keeps the checkpoint verification read-only and in one result set", () => {
    const verification = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/verification/checkpoint1_readonly.sql"),
      "utf8",
    );
    const withoutComments = verification.replace(/--.*$/gm, " ");
    const withoutStringLiterals = withoutComments.replace(/'(?:''|[^'])*'/g, "''");

    expect((withoutComments.match(/;/g) || [])).toHaveLength(1);
    expect(withoutStringLiterals).not.toMatch(
      /\b(?:insert|update|delete|alter|drop|create|grant|revoke|truncate)\b/i,
    );
    expect(withoutComments).not.toMatch(/vault|decrypted_secret/i);
    expect(withoutComments).toContain("select check_name, status, detail");
  });
});
