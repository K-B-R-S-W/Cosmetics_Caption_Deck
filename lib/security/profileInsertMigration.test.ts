import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationsDirectory = path.resolve(process.cwd(), "supabase/migrations");

function loadProfileHardeningMigration(): string {
  const matches = fs
    .readdirSync(migrationsDirectory)
    .filter((name) => name.endsWith("_harden_profile_insert.sql"));

  expect(matches).toHaveLength(1);
  return fs.readFileSync(path.join(migrationsDirectory, matches[0]), "utf8");
}

function normalizedSql(): string {
  return loadProfileHardeningMigration()
    .replace(/--.*$/gm, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

describe("profile INSERT hardening migration", () => {
  it("drops the unsafe INSERT policy and does not replace it", () => {
    const sql = normalizedSql();

    expect(sql).toContain(
      'drop policy if exists "enable insert for authentication trigger" on public.profiles;',
    );
    expect(sql).not.toMatch(/create policy [^;]+ on public\.profiles for insert/);
  });

  it("revokes direct INSERT from every client-facing role", () => {
    expect(normalizedSql()).toContain(
      "revoke insert on table public.profiles from public, anon, authenticated;",
    );
  });

  it("pins the SECURITY DEFINER owner and search path", () => {
    const sql = normalizedSql();

    expect(sql).toContain("alter function public.handle_new_user() owner to postgres;");
    expect(sql).toContain("alter function public.handle_new_user() set search_path = '';");
    expect(sql).toContain(
      "revoke execute on function public.handle_new_user() from public, anon, authenticated;",
    );
    expect(sql).toContain(
      "grant execute on function public.handle_new_user() to supabase_auth_admin;",
    );
  });
});
