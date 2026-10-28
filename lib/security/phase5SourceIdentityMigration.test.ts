import fs from "node:fs";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

const source = fs.readFileSync("supabase/migrations/20261028100001_phase5_stage_e_source_identity.sql", "utf8");
const sql = source.replace(/--[^\n]*/g, "").replace(/\s+/g," ").toLowerCase();
const verification = fs.readFileSync("supabase/verification/phase5_stage_e_readonly.sql","utf8");
const signature = "save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb)";
describe("Stage 5E source identity migration static contracts", () => {
  it("adds only the versioned pair and replaces only the private legacy helper", () => {
    expect([...source.matchAll(/CREATE OR REPLACE FUNCTION ([^(]+)/g)].map(m=>m[1])).toEqual([
      "project_private.save_owned_project_v2", "public.save_owned_project_v2", "project_private.save_owned_project",
    ]);
    expect(sql).not.toMatch(/(?:grant|revoke).*?on (?:table|all|schema)/);
    expect(sql).not.toMatch(/alter table|add column|create policy|alter default privileges/);
    expect(source).toContain("NOT APPLIED");
  });
  it("uses exact ACLs, definer/invoker modes and empty paths", () => {
    for(const name of ["project_private."+signature,"public."+signature,"project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)"]) {
      expect(sql).toContain(`alter function ${name} owner to postgres`);
      expect(sql).toContain(`revoke all on function ${name} from public, anon, authenticated`);
      expect(sql).toContain(`grant execute on function ${name} to authenticated`);
    }
    expect(sql.match(/security definer set search_path = ''/g)).toHaveLength(2);
    expect(sql.match(/security invoker set search_path = ''/g)).toHaveLength(1);
  });
  it("keeps ownership/CAS before identity diagnostics and atomic no-op/write bounds", () => {
    const body=source.match(/AS \$save_v2\$([\s\S]*?)\$save_v2\$/)![1];
    expect(body.indexOf("owner_id = auth.uid() FOR UPDATE")).toBeLessThan(body.indexOf("PROJECT_REVISION_CONFLICT"));
    expect(body.indexOf("PROJECT_REVISION_CONFLICT")).toBeLessThan(body.indexOf("IF p_source_fingerprint IS NOT NULL"));
    for(const part of ["2097152","> 4096","9007199254740991","existing.source_fingerprint IS NOT DISTINCT FROM p_source_fingerprint","source_fingerprint=p_source_fingerprint,version=p.version+1","PROJECT_REVISION_OVERFLOW"]) expect(body).toContain(part);
    expect(body).not.toMatch(/\bIF\b(?:(?!\bTHEN\b|;)[\s\S])*\bCASE\b/);
  });
  it("keeps old tabs compatible but clears identity on changed summary", () => {
    const body=source.match(/AS \$legacy\$([\s\S]*?)\$legacy\$/)![1];
    expect(body).toContain("owner_id=auth.uid() FOR UPDATE");
    expect(body).toContain("retained_identity := existing.source_fingerprint");
    expect(body).toContain("IF existing.source_metadata IS DISTINCT FROM p_source_metadata THEN retained_identity := NULL");
    expect(body).toContain("project_private.save_owned_project_v2(");
  });
  it("fingerprints reviewed bodies and accepts only known rerun bodies", () => {
    expect(sql).toContain("lock table public.projects in share row exclusive mode");
    expect(sql).toContain("set local lock_timeout = '5s'");
    expect(sql).toContain("project_existing_function_drift");
    const rows=[...source.matchAll(/\('([^']+)',(?:true|false),ARRAY\[([^\]]+)\]::text\[\],(?:true|false)\)/g)];
    expect(rows).toHaveLength(10);
    for(const [tag,name] of [["save_v2","project_private.save_owned_project_v2"],["wrapper_v2","public.save_owned_project_v2"],["legacy","project_private.save_owned_project"]]) {
      const body=source.match(new RegExp(`AS \\$${tag}\\$([\\s\\S]*?)\\$${tag}\\$`))![1];
      const hash=createHash("md5").update(body.replace(/\r\n/g,"\n")).digest("hex");
      expect(rows.find(r=>r[1].startsWith(name+"("))![2]).toContain(hash);
      expect(verification).toContain(hash);
    }
  });
  it("verification emits one json result covering the merged grant/hash/exposure set", () => {
    expect(verification.replace(/--[^\n]*/g, "").match(/;/g)).toHaveLength(1);
    for(const key of ["functions_pass","function_bodies_hash_list","unexpected_private_execute","unexpected_executors","direct_writes_denied","private_tables_pass","exposed_schemas"]) expect(verification).toContain(`'${key}'`);
    expect(verification).toContain(signature);
    expect(verification).not.toMatch(/\b(?:UPDATE|DELETE|INSERT|ALTER|CREATE)\s+(?:public\.|TABLE|FUNCTION)/);
  });
  it("identity is absent from summary and Duplicate return contracts; owner load remains scoped", () => {
    const repo=fs.readFileSync("lib/projects/projectPersistenceServer.ts","utf8");
    expect(repo).toContain('.eq("owner_id", ownerId)');
    const summary=fs.readFileSync("lib/projects/projectState.ts","utf8");
    expect(summary).not.toContain("source_fingerprint");
    const duplicate=fs.readFileSync("supabase/migrations/20261028100000_phase5_stage_d_project_duplicate.sql","utf8");
    expect(duplicate).toContain("RETURNS TABLE(id uuid, title text, updated_at timestamptz, version integer, status text, source_metadata jsonb)");
  });
  // Static predicate truth table, not PostgreSQL execution. Read the actual
  // allowlist and schema exception from both SQL files rather than a test copy.
  it.each([
    ["public", "service_role", false],
    ["project_private", "service_role", true],
    ["other_schema", "service_role", true],
    ["public", "anon", true],
    ["project_private", "anon", true],
    ["public", "PUBLIC", true],
    ["project_private", "PUBLIC", true],
    ["public", "other_role", true],
    ["project_private", "other_role", true],
    ["public", "postgres", false],
    ["project_private", "authenticated", false],
  ] as const)("executor drift for %s/%s is %s", (schema, grantee, rejected) => {
    for (const text of [source, verification]) {
      const predicate = text.match(/WHERE a\.privilege_type='EXECUTE' AND a\.grantee NOT IN \(([^)]+)\)\s+AND NOT \(a\.grantee='([^']+)'::regrole AND p\.pronamespace='([^']+)'::regnamespace\)/);
      expect(predicate).not.toBeNull();
      const allowed = [...predicate![1].matchAll(/'([^']+)'::regrole/g)].map(m => m[1]);
      expect(allowed).toEqual(["postgres", "authenticated"]);
      expect(predicate!.slice(2)).toEqual(["service_role", "public"]);
      const exception = grantee === predicate![2] && schema === predicate![3];
      expect(!allowed.includes(grantee) && !exception).toBe(rejected);
    }
  });
  it("changes no function body, hash, grant or revoke in the preflight follow-up", () => {
    // Frozen from the reviewed Part 2A contract, independent of the live catalog.
    const hashes = ["7d514ae7f264f35efce32ef4010c4f4c", "e193e1df3db877dcd4d37bc989c7b270", "8e0a4d67f00b0dfba698703a3d3dfa45"];
    for (const [index, tag] of ["save_v2", "wrapper_v2", "legacy"].entries()) {
      const body = source.match(new RegExp(`AS \\$${tag}\\$([\\s\\S]*?)\\$${tag}\\$`))![1];
      expect(createHash("md5").update(body.replace(/\r\n/g, "\n")).digest("hex")).toBe(hashes[index]);
    }
  });
});
