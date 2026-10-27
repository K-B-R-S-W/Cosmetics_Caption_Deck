import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const migrationsDirectory = path.resolve(root, "supabase/migrations");

function migrationSql(): string {
  const matches = fs
    .readdirSync(migrationsDirectory)
    .filter((name) => name.endsWith("_phase2_step6_atomic_reservation.sql"));
  expect(matches).toHaveLength(1);
  return fs.readFileSync(path.join(migrationsDirectory, matches[0]), "utf8");
}

function normalizedSql(): string {
  return migrationSql().replace(/--.*$/gm, " ").replace(/\s+/g, " ").toLowerCase();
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
  return latest.replace(/--.*$/gm, " ").replace(/\s+/g, " ").toLowerCase();
}

describe("Step 6 atomic reservation migration", () => {
  it("stores every approved limit in a mutable singleton config row", () => {
    const sql = normalizedSql();
    expect(sql).toContain("1000000000, 800000000, 16777216, 5, 60, null, null, 8100, 82800");
    expect(sql).toContain("create table if not exists public.transcription_reservation_config");
  });

  it("restricts the private bucket to 16 MiB audio/wav uploads", () => {
    const sql = normalizedSql();
    expect(sql).toContain("file_size_limit = 16777216");
    expect(sql).toContain("allowed_mime_types = array['audio/wav']");
  });

  it("derives the immutable path and atomically reserves job, quota, and capacity", () => {
    const sql = normalizedSql();
    expect(sql).toContain("v_path := p_user_id::text || '/' || p_project_id::text || '/' || v_job_id::text || '/audio'");
    expect(sql).toContain("insert into public.transcription_jobs");
    expect(sql).toContain("set reserved_count = reserved_count + 1");
    expect(sql).toContain("set reserved_bytes = reserved_bytes + v_config.audio_byte_ceiling");
    expect(sql).not.toMatch(/reserve_transcription_job\([\s\S]*p_(?:audio_)?path/);
  });

  it("serializes per-user requests and exempts same-key replays from rate counting", () => {
    const sql = normalizedSql();
    const replayLookup = sql.indexOf("and tj.idempotency_key = p_idempotency_key");
    const attemptCount = sql.indexOf("from public.transcription_reservation_attempts as a");
    expect(sql).toContain("from public.profiles as p where p.id = p_user_id for update");
    expect(replayLookup).toBeGreaterThan(0);
    expect(attemptCount).toBeGreaterThan(replayLookup);
    expect(sql).toContain("create unique index if not exists idx_transcription_jobs_owner_idempotency");
  });

  it("supersedes only stale reserved or uploading jobs and retains capacity until deletion", () => {
    const sql = normalizedSql();
    expect(sql).toContain("if v_active.status in ('reserved', 'uploading')");
    expect(sql).toContain("and v_active.upload_deadline_at <= v_now");
    expect(sql).toContain("cleanup_pending = true");
    expect(sql).toContain("reserved_bytes = greatest(0, reserved_bytes - v_reserved_bytes)");
  });

  it("uses fixed search paths and service-role-only mutation RPCs", () => {
    const sql = normalizedSql();
    for (const signature of [
      "reserve_transcription_job(uuid, uuid, bigint, uuid, text)",
      "recover_stale_leases()",
      "cleanup_expired_jobs(integer)",
      "mark_storage_cleanup_succeeded(uuid, uuid)",
    ]) {
      expect(sql).toContain(`revoke all on function public.${signature} from public, anon, authenticated;`);
      expect(sql).toContain(`grant execute on function public.${signature} to service_role;`);
    }
    expect((sql.match(/set search_path = ''/g) ?? [])).toHaveLength(4);
  });

  it("uses configured upload deadlines in the final stale-job functions", () => {
    const recovery = latestFunctionSql("recover_stale_leases()");
    const cleanup = latestFunctionSql("cleanup_expired_jobs");
    for (const definition of [recovery, cleanup]) {
      expect(definition).not.toContain("interval '1 hour'");
      expect(definition).not.toMatch(/make_interval\s*\(\s*secs\s*=>\s*3600\s*\)/);
    }

    expect(recovery).toContain("tj.upload_deadline_at");
    expect(recovery).toContain("c.active_upload_slot_seconds");
    expect(cleanup).toContain("c.orphan_retention_seconds");

    const uploadBranch = recovery.slice(
      recovery.indexOf("and tj.status in ('reserved', 'uploading')"),
      recovery.indexOf("insert into public.cleanup_run_history"),
    );
    expect(uploadBranch).toContain("set status = 'expired'");
    expect(uploadBranch).toContain("cleanup_pending = true");
    expect(uploadBranch).not.toContain("set status = 'timed_out'");
  });

  it("prunes reservation attempts older than one day during lease recovery", () => {
    const recovery = latestFunctionSql("recover_stale_leases()");
    expect(recovery).toContain("delete from public.transcription_reservation_attempts");
    expect(recovery).toContain("attempted_at < v_now - interval '1 day'");
  });

  it("removes direct access to cleanup claims and other internal job columns", () => {
    const sql = normalizedSql();
    expect(sql).toContain("revoke select on table public.transcription_jobs from public, anon, authenticated");
    const safeGrant = sql.slice(
      sql.indexOf("grant select ("),
      sql.indexOf(") on public.transcription_jobs to authenticated"),
    );
    expect(safeGrant).not.toContain("cleanup_claim_token");
    expect(safeGrant).not.toContain("audio_path");
    expect(safeGrant).not.toContain("lease_owner");
  });

  it("never deletes Storage metadata or objects", () => {
    expect(normalizedSql()).not.toMatch(/delete\s+from\s+storage\.(?:objects|buckets)/);
  });
});

it("preserves the safe-job whitelist after the Phase 5 ACL normalization", () => {
  const matches = fs
    .readdirSync(migrationsDirectory)
    .filter((name) => name.endsWith("_phase5_stage_a_foundations.sql"));
  expect(matches).toHaveLength(1);
  const sql = fs
    .readFileSync(path.join(migrationsDirectory, matches[0]), "utf8")
    .replace(/--[^\n]*/g, " ")
    .replace(/\s+/g, " ")
    .toLowerCase();
  const safe = sql.match(
    /grant select\(([^)]+)\) on public[.]transcription_jobs to authenticated/,
  );
  expect(safe).not.toBeNull();
  const original = normalizedSql().match(
    /grant select \(([^)]+)\) on public[.]transcription_jobs to authenticated/,
  );
  expect(safe![1].split(",").map((s) => s.trim())).toEqual(
    original![1].split(",").map((s) => s.trim()),
  );
  expect(sql).toContain(
    "revoke all privileges on table public.%i from public, anon, authenticated, service_role",
  );
  expect(sql).toContain(
    "revoke select (%s), insert (%s), update (%s), references (%s)",
  );
  expect(sql).not.toMatch(
    /grant select on public[.]transcription_jobs to authenticated/,
  );
});

describe("transcription job query safety", () => {
  it("does not use select-star on transcription_jobs in application code", () => {
    const roots = ["app", "components", "lib"];
    const offenders: string[] = [];

    const visit = (directory: string) => {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const absolute = path.join(directory, entry.name);
        if (entry.isDirectory()) visit(absolute);
        else if (/\.(?:ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".test.ts")) {
          const source = fs.readFileSync(absolute, "utf8");
          if (/from\(["']transcription_jobs["']\)[\s\S]{0,300}?\.select\(["']\*["']\)/.test(source)) {
            offenders.push(path.relative(root, absolute));
          }
        }
      }
    };

    for (const directory of roots) visit(path.resolve(root, directory));
    expect(offenders).toEqual([]);
  });
});
