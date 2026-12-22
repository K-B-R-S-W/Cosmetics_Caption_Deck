import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync("supabase/migrations/20261222100000_smart_styles_saved_designs.sql", "utf8");
const rollback = readFileSync("supabase/rollback/smart_styles_saved_designs_rollback.sql", "utf8");
const clean = sql.replace(/--[^\n]*/g, "");

describe("saved designs migration", () => {
  it("keeps both tables private to the server", () => {
    for (const table of ["saved_designs", "smart_style_calls"]) {
      expect(clean).toMatch(new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY`));
      expect(clean).toMatch(new RegExp(`REVOKE ALL ON TABLE public\\.${table} FROM PUBLIC, anon, authenticated, service_role`));
      expect(clean).not.toMatch(new RegExp(`CREATE POLICY[^;]+${table}`));
    }
    expect(clean).not.toMatch(/GRANT[^;]+TO[^;]*\b(authenticated|anon|PUBLIC)\b/);
  });
  it("pins the search path of every function and lets only the server call them", () => {
    const functions = clean.match(/CREATE FUNCTION[\s\S]*?\$\$;/g) ?? [];
    expect(functions).toHaveLength(5);
    for (const fn of functions) expect(fn).toMatch(/SECURITY DEFINER SET search_path = ''/);
    expect(clean).toMatch(/TO service_role;/);
  });
  it("runs in one transaction and can be undone", () => {
    expect(clean.trim().startsWith("BEGIN;")).toBe(true);
    expect(clean).toMatch(/COMMIT;/);
    for (const name of ["forget_alignment_words", "projects_forget_alignment_words", "take_smart_style_call", "delete_saved_design", "save_design", "list_saved_designs"]) expect(rollback).toContain(name);
    expect(rollback).toMatch(/DROP TABLE IF EXISTS public\.saved_designs/);
  });
});

describe("cleanup fix for projects deleted while transcribing", () => {
  const fix = readFileSync("supabase/migrations/20261222110000_cleanup_cancelled_deleted_jobs.sql", "utf8").replace(/--[^\n]*/g, "");
  const undo = readFileSync("supabase/rollback/cleanup_cancelled_deleted_jobs_rollback.sql", "utf8");
  it("lets cancelled jobs be cleaned only when their project is being deleted", () => {
    expect(fix).toMatch(/tj\.status <> 'cancelled' or exists \(\s*select 1 from public\.projects dp where dp\.id = tj\.project_id and dp\.deletion_requested_at is not null\)\)/);
    // Everything that kept work away from projects still inside their safety window stays.
    expect(fix).toMatch(/p\.deletion_requested_at is not null and p\.purge_after>pg_catalog\.clock_timestamp\(\)/);
    expect(fix).toMatch(/SET search_path TO ''/);
    expect(fix).not.toMatch(/GRANT[^;]+TO[^;]*\b(authenticated|anon|PUBLIC)\b/);
    expect(fix.trim().startsWith("BEGIN;")).toBe(true);
  });
  it("can be undone to the old rule", () => {
    expect(undo).toMatch(/and tj\.status <> 'cancelled'\n/);
    expect(undo).not.toMatch(/or exists \(\s*select 1 from public\.projects dp/);
  });
});
