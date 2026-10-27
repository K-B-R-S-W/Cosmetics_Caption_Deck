import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
const matches = fs
  .readdirSync("supabase/migrations")
  .filter((n) => n.endsWith("_phase5_stage_c_project_mutations.sql"));
const source =
  matches.length === 1
    ? fs.readFileSync(path.join("supabase/migrations", matches[0]), "utf8")
    : "";
const sql = source
  .replace(/--[^\n]*/g, "")
  .replace(/\s+/g, " ")
  .toLowerCase();
const verification = fs
  .readFileSync("supabase/verification/phase5_stage_c_readonly.sql", "utf8")
  .replace(/--[^\n]*/g, "")
  .toLowerCase();
const signatures = [
  "project_private.create_owned_project(text)",
  "project_private.rename_owned_project(uuid,integer,text)",
  "public.create_owned_project(text)",
  "public.rename_owned_project(uuid,integer,text)",
];
describe("Phase 5C migration SQL-text contracts only (not SQL execution)", () => {
  it("resolves one CLI timestamp migration, bounded-lock transaction and schema reload", () => {
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatch(/^\d{14}_phase5_stage_c_project_mutations.sql$/);
    expect(sql).toContain("begin;");
    expect(sql).toContain("set local lock_timeout = '5s'");
    expect(sql).toContain(
      "lock table public.projects in share row exclusive mode",
    );
    expect(sql.trim()).toMatch(/commit; notify pgrst, 'reload schema';$/);
  });
  it("counts invalid legacy titles and adds validated bounds without rewriting rows", () => {
    expect(sql).toContain("select pg_catalog.count(*) into invalid_count");
    expect(sql).toContain("project_title_invalid_count:%");
    expect(sql).toContain(
      "pg_catalog.btrim(title, u&' \\00a0\\1680\\2000\\2001\\2002\\2003\\2004\\2005\\2006\\2007\\2008\\2009\\200a\\202f\\205f\\3000\\feff')",
    );
    expect(sql).toContain("between 1 and 120");
    expect(sql).toContain("\\0001-\\001f\\007f-\\009f");
    expect(sql).toContain("not valid");
    expect(sql).toContain("validate constraint projects_title_bounds_check");
    expect(sql).not.toContain("set title = pg_catalog.btrim");
  });
  it("sets independent helper identity, empty search paths, owner filters and row lock", () => {
    expect(
      sql.match(/language plpgsql security definer set search_path = ''/g),
    ).toHaveLength(2);
    expect(
      sql.match(/language sql security invoker set search_path = ''/g),
    ).toHaveLength(2);
    expect(sql.match(/if owner_uid is null/g)).toHaveLength(2);
    expect(sql.match(/p.owner_id = auth.uid\(\)/g)).toHaveLength(4);
    expect(sql).toContain("for update");
    expect(sql).not.toMatch(/p_owner|p_user|execute\s+format|execute\s+'/);
    for (const signature of signatures)
      expect(sql).toContain(`alter function ${signature} owner to postgres`);
  });
  it("creates with owner advisory lock, 100 cap and only exact empty draft row", () => {
    expect(sql).toContain(
      "pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner_uid::text, 5371))",
    );
    expect(sql).toContain("where p.owner_id = auth.uid()) >= 100");
    expect(sql).toContain("raise exception 'project_limit_reached'");
    expect(sql).toContain(
      "values (auth.uid(),normalized,'{}'::jsonb,'{}'::jsonb,1,null,null,'draft')",
    );
    expect(sql.indexOf("pg_advisory_xact_lock")).toBeLessThan(
      sql.indexOf("insert into public.projects"),
    );
  });
  it("orders ownership before conflict, preserves same-title revision and rejects overflow", () => {
    const body = sql.split("as $rename$")[1].split("$rename$")[0];
    expect(body.indexOf("if not found")).toBeLessThan(
      body.indexOf("existing.version <> p_expected_revision"),
    );
    expect(body).toContain(
      "if existing.title = normalized then return query select",
    );
    expect(body).toContain("if existing.version = 2147483647");
    expect(body).toContain("set title=normalized,version=p.version+1");
    expect(body).not.toMatch(
      /set[^;]*(caption_document|source_metadata|status|updated_at)\s*=/,
    );
  });
  it("revokes first and grants exactly four authenticated EXECUTE signatures", () => {
    const grants = [
      ...sql.matchAll(/grant execute on function ([^;]+) to authenticated;/g),
    ].map((m) => m[1]);
    expect(grants.sort()).toEqual([...signatures].sort());
    for (const signature of signatures) {
      const revoke = `revoke all on function ${signature} from public, anon, authenticated;`;
      expect(sql).toContain(revoke);
      expect(sql.indexOf(revoke)).toBeLessThan(
        sql.indexOf(`grant execute on function ${signature}`),
      );
    }
    expect(sql).toContain(
      "grant usage on schema project_private to authenticated",
    );
    expect(sql).toContain("project_private_execute_drift");
    expect(sql).not.toMatch(
      /on all functions|alter default privileges|grant[^;]+to (public|anon);/,
    );
  });
  it("removes both direct table and complete column INSERT/UPDATE without widening service grants", () => {
    expect(sql).toContain(
      "revoke insert, update on table public.projects from authenticated",
    );
    expect(sql).toMatch(
      /revoke insert \(id,owner_id,title,caption_document,source_metadata,version,created_at,updated_at,source_fingerprint,document_schema_version,status\), update \(id,owner_id,title,caption_document,source_metadata,version,created_at,updated_at,source_fingerprint,document_schema_version,status\) on public.projects from authenticated/,
    );
    expect(sql).not.toMatch(
      /grant[^;]*(service_role|delete)|create table|add column|references public\.|on delete|create[^;]*duplicate|request_key|receipt|storage\./,
    );
  });
  it("verification SELECTs inspect exact roles/signatures and unexpected private functions", () => {
    for (const signature of signatures)
      expect(verification).toContain(signature);
    expect(verification).toContain(
      "has_function_privilege('authenticated',p.oid,'execute')",
    );
    expect(verification).toContain(
      "has_function_privilege('anon',p.oid,'execute')",
    );
    expect(verification).toContain("a.grantee=0");
    expect(verification).toContain("unexpected_authenticated_execute");
    expect(verification).toContain("has_column_privilege");
    expect(verification).toContain("convalidated");
    expect(verification).toContain("pgrst.db_schemas");
    expect(verification).toContain("p.proconfig");
    expect(verification).toContain("invalid_title_count");
    for (const statement of verification
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean))
      expect(statement).toMatch(/^(select|with)\b/);
  });
});
