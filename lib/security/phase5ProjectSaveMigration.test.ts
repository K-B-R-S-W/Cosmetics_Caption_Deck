import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createProjectDocument } from "@/lib/captions/document";
import { DOCUMENT_KEYS, STYLE_KEYS } from "@/lib/projects/projectDocument";
const filename = fs
  .readdirSync("supabase/migrations")
  .filter((n) => n.endsWith("_phase5_stage_d_project_save.sql"));
const sql = fs.readFileSync(
  path.join("supabase/migrations", filename[0]),
  "utf8",
);
const verification = fs.readFileSync(
  "supabase/verification/phase5_stage_d_readonly.sql",
  "utf8",
);
const body = sql.split("AS $save$")[1].split("$save$;")[0];
const signature = "save_owned_project(uuid,integer,jsonb,integer,text,jsonb)";
const withoutComments = (text: string) => text.replace(/--[^\r\n]*/g, "");
function conditions(text: string) {
  return [
    ...withoutComments(text)
      .replace(/\bEND\s+(?:IF|LOOP)\s*;/gi, ";")
      .matchAll(/\b(?:IF|ELSIF|WHILE)\b([\s\S]*?)\b(?:THEN|LOOP)\b/gi),
  ].map((m) => m[1]);
}
describe("5D save migration SQL-text contracts ONLY; no PostgreSQL execution", () => {
  it("adds exactly one transactional migration with reload after commit", () => {
    expect(filename).toHaveLength(1);
    expect(sql).toMatch(/BEGIN;\s+SET LOCAL lock_timeout = '5s';/);
    expect(sql).toMatch(/COMMIT;\s+NOTIFY pgrst, 'reload schema';/);
    expect(sql.match(/CREATE OR REPLACE FUNCTION/g) ?? []).toHaveLength(2);
    expect(sql).toMatch(
      /LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''/,
    );
    expect(sql).toMatch(/LANGUAGE sql SECURITY INVOKER SET search_path = ''/);
  });
  it("fails closed with count-only preflight; accepts only three private callable signatures", () => {
    const preflight = sql.split("DO $preflight$")[1].split("$preflight$;")[0];
    expect(preflight).toContain("PROJECT_PRIVATE_EXECUTE_DRIFT_COUNT:%");
    expect(preflight).toContain("PROJECT_PRIVATE_TABLE_GRANT_DRIFT_COUNT:%");
    expect(preflight).toContain("has_any_column_privilege");
    expect(preflight).toContain("has_table_privilege");
    expect(
      [...preflight.matchAll(/'project_private\.([^']+)'/g)]
        .map((m) => m[1])
        .sort(),
    ).toEqual(
      [
        "create_owned_project(text)",
        "rename_owned_project(uuid,integer,text)",
        signature,
      ].sort(),
    );
    expect(preflight).toContain(
      "pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')",
    );
  });
  it("independently checks uid and owned row lock before revision and payload details", () => {
    const positions = [
      "IF owner_uid IS NULL",
      "WHERE p.id=p_project_id AND p.owner_id = auth.uid() FOR UPDATE",
      "IF NOT FOUND",
      "IF p_expected_revision IS NULL",
      "IF existing.version <> p_expected_revision",
      "IF p_document_schema_version",
    ].map((text) => body.indexOf(text));
    expect(positions.every((n) => n >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(body).toContain(
      "IF existing.version <> p_expected_revision THEN RAISE EXCEPTION 'PROJECT_REVISION_CONFLICT'; END IF;",
    );
    expect(body.indexOf("PROJECT_REVISION_CONFLICT")).toBeLessThan(
      body.indexOf("existing.caption_document = p_document"),
    );
    expect(
      [...body.matchAll(/RAISE EXCEPTION '([^']+)'/g)].map((m) => m[1]),
    ).toEqual(
      expect.arrayContaining([
        "PROJECT_NOT_FOUND",
        "PROJECT_VALIDATION",
        "PROJECT_REVISION_CONFLICT",
        "PROJECT_REVISION_OVERFLOW",
        "PROJECT_DOCUMENT_TOO_LARGE",
        "PROJECT_DOCUMENT_INVALID",
      ]),
    );
    expect(
      new Set([...body.matchAll(/RAISE EXCEPTION '([^']+)'/g)].map((m) => m[1]))
        .size,
    ).toBe(6);
  });
  it("preserves no-op revision/time and allows no-op before overflow", () => {
    expect(body).toContain(
      "existing.caption_document = p_document AND existing.document_schema_version = p_document_schema_version",
    );
    expect(body).toContain(
      "existing.title = normalized AND existing.source_metadata = p_source_metadata",
    );
    expect(body).toMatch(
      /RETURN QUERY SELECT existing.version::integer,existing.updated_at::timestamptz,false;\s+RETURN;/,
    );
    expect(body.indexOf("RETURN QUERY SELECT")).toBeLessThan(
      body.indexOf("IF existing.version = 2147483647"),
    );
    expect(body.indexOf("PROJECT_REVISION_OVERFLOW")).toBeLessThan(
      body.indexOf("RETURN QUERY UPDATE"),
    );
  });
  it("limits UPDATE to the atomic snapshot and edit revision, rechecking owner", () => {
    const update = body.split("RETURN QUERY UPDATE public.projects AS p")[1];
    expect(update).toContain(
      "WHERE p.id=p_project_id AND p.owner_id = auth.uid()",
    );
    expect(update).toContain("RETURNING p.version,p.updated_at,true;");
    const columns = [...update.split("WHERE")[0].matchAll(/\b(\w+)\s*=/g)].map(
      (m) => m[1],
    );
    expect(columns).toEqual([
      "caption_document",
      "document_schema_version",
      "title",
      "source_metadata",
      "version",
    ]);
    expect(update).toContain("version=p.version+1");
    expect(withoutComments(sql).replace(/'(?:[^']|'')*'/g, "''")).not.toMatch(
      /\b(?:INSERT INTO|DELETE FROM|TRUNCATE|UPSERT)\b/i,
    );
  });
  it("enforces UTF8 canonical byte bounds, coarse shape and strict metadata/title", () => {
    expect(body).toContain(
      "pg_catalog.octet_length(pg_catalog.convert_to(p_document::text,'UTF8')) > 2097152",
    );
    expect(body).toContain(
      "pg_catalog.octet_length(pg_catalog.convert_to(p_source_metadata::text,'UTF8')) > 4096",
    );
    expect(body).toContain("p_document_schema_version IS DISTINCT FROM 17");
    expect(body).toContain(
      "(p_document->'version') IS DISTINCT FROM '17'::jsonb",
    );
    for (const field of [
      "globalStyle",
      "position",
      "highlight",
      "wordTiming",
      "transition",
    ])
      expect(body).toContain(
        `pg_catalog.jsonb_typeof(p_document->'${field}') IS DISTINCT FROM 'object'`,
      );
    expect(body).toContain(
      "pg_catalog.jsonb_typeof(p_document->'cues') IS DISTINCT FROM 'array'",
    );
    expect(body).toContain(
      "pg_catalog.jsonb_typeof(cue.value->'words') IS DISTINCT FROM 'array'",
    );
    expect(body).toContain(
      "p_source_metadata - ARRAY['fileName','duration','width','height','container']",
    );
    expect(body).toContain("BETWEEN 1 AND 255");
    expect(body).toContain("BETWEEN 1 AND 120");
    expect(body).toContain("'video/mp4','video/quicktime','video/webm'");
    const old = fs.readFileSync(
      "supabase/migrations/20261027113758_phase5_stage_c_project_mutations.sql",
      "utf8",
    );
    expect(body.match(/normalized := pg_catalog\.btrim\([^;]+;/)![0]).toBe(
      old.match(/normalized := pg_catalog\.btrim\([^;]+;/)![0],
    );
  });
  it("computes CASE outside IF/ELSIF/WHILE conditions (PL/pgSQL parser regression)", () => {
    expect(body).toContain("max_value numeric;");
    expect(body).toContain(
      "max_value := CASE WHEN field_name='duration' THEN 86400 ELSE 100000 END;",
    );
    expect(body).toContain(
      "(p_source_metadata->>field_name)::numeric > max_value",
    );
    expect(conditions(body).length).toBeGreaterThan(10);
    for (const condition of conditions(body))
      expect(condition).not.toMatch(/\bCASE\b/i);
    expect(
      conditions(
        "IF n > CASE WHEN k='duration' THEN 86400 ELSE 100000 END THEN NULL; END IF;",
      )[0],
    ).toMatch(/\bCASE\b/);
  });
  it("guards decoder, SQL key list and complete factory/globalStyle keys against format drift", () => {
    const parsed = [
      ...body
        .match(/document_keys text\[\] := ARRAY\[([^\]]+)\]/)![1]
        .matchAll(/'([^']+)'/g),
    ].map((m) => m[1]);
    expect(parsed.sort()).toEqual([...DOCUMENT_KEYS].sort());
    expect(parsed).toEqual(Object.keys(createProjectDocument()).sort());
    expect([...STYLE_KEYS].sort()).toEqual(
      Object.keys(createProjectDocument().globalStyle).sort(),
    );
  });
  it("sets postgres owners, revokes before exactly two explicit authenticated grants", () => {
    const grants = [
      ...sql.matchAll(/GRANT EXECUTE ON FUNCTION ([^;]+) TO authenticated;/g),
    ].map((m) => m[1]);
    expect(grants.sort()).toEqual(
      [`project_private.${signature}`, `public.${signature}`].sort(),
    );
    const firstGrant = sql.indexOf("GRANT EXECUTE");
    for (const schema of ["project_private", "public"]) {
      const owner = `ALTER FUNCTION ${schema}.${signature} OWNER TO postgres;`;
      const revoke = `REVOKE ALL ON FUNCTION ${schema}.${signature} FROM PUBLIC, anon, authenticated;`;
      expect(sql).toContain(owner);
      expect(sql).toContain(revoke);
      expect(sql.indexOf(revoke)).toBeLessThan(firstGrant);
    }
    expect(withoutComments(sql)).not.toMatch(
      /ON ALL FUNCTIONS|ALTER DEFAULT PRIVILEGES|GRANT\s+.*\s+ON\s+(?:TABLE|SCHEMA)|service_role|ALTER TABLE|CREATE TABLE|CREATE INDEX|CREATE SCHEMA|DROP\s|CASCADE|duplicate_owned_project/i,
    );
  });
  it("provides SELECT-only merged six-function matrix and one JSON result covering every catalog check", () => {
    const keys = [
      ...verification.matchAll(
        /'((?:public|project_private)\.(?:create|rename|save)_owned_project\([^']+\))'/g,
      ),
    ].map((m) => m[1]);
    expect(new Set(keys).size).toBe(6);
    const statements = withoutComments(verification).replace(
      /'(?:[^']|'')*'/g,
      "''",
    );
    expect(statements).not.toMatch(
      /\b(?:CREATE|ALTER|DROP|GRANT|REVOKE|INSERT|UPDATE|DELETE|DO|CALL)\b/i,
    );
    for (const expected of [
      "functions_pass",
      "security_matches",
      "owner_matches",
      "empty_search_path",
      "authenticated_execute",
      "anon_execute",
      "public_execute",
      "unexpected_private_execute",
      "private_tables_pass",
      "has_any_column_privilege",
      "direct_table",
      "direct_columns",
      "public_project_writes",
      "direct_writes_denied",
      "rls_enabled",
      "title_constraint_validated",
      "phase5_stage_d_verification",
    ])
      expect(verification).toContain(expected);
    expect(verification).toContain("AS phase5_stage_d_verification;");
    expect(verification).toContain("projects_title_bounds_check");
  });
});
