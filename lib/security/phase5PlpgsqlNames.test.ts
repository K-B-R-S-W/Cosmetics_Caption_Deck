import fs from "node:fs";
import { describe, expect, it } from "vitest";

const files = [
  "supabase/migrations/20261029035714_phase5_stage_f_project_deletion.sql",
  "supabase/verification/phase5_stage_f_readonly.sql",
  "supabase/rollback/phase5_stage_f_f1_rollback.sql",
] as const;
type Block = { name: string; body: string; outputs: string[]; parameters: string[]; offset: number };
const blank = (text: string) => text.replace(/[^\n]/g, " ");
// Lexical guard, not a PostgreSQL parser. Keep offsets for actionable line numbers.
function mask(text: string) {
  return text.replace(/--[^\n]*|\/\*[\s\S]*?\*\/|(?:[eE]|[uU]&)?'(?:''|\\.|[^'\\])*'|\$(\w*)\$[\s\S]*?\$\1\$/g, blank);
}
function blocks(sql: string): Block[] {
  const result: Block[] = [];
  for (const m of sql.matchAll(/\bDO\s+(\$\w*\$)([\s\S]*?)\1\s*;/gi))
    result.push({ name: `DO ${m[1]}`, body: m[2], outputs: [], parameters: [], offset: m.index! + m[0].indexOf(m[1]) + m[1].length });
  for (const m of sql.matchAll(/CREATE OR REPLACE FUNCTION\s+([\w.]+)\s*\((.*?)\)(.*?)\bAS\s+(\$\w*\$)(.*?)\4\s*;/gis)) {
    const outputs = (m[3].match(/RETURNS\s+TABLE\s*\(([^)]*)\)/i)?.[1] ?? "").split(",").map((field) => field.trim().match(/^(\w+)\s+/)?.[1]).filter((name): name is string => !!name);
    const parameters: string[] = [];
    for (const argument of m[2].split(",")) {
      const field = argument.trim().match(/^(?:(INOUT|OUT|IN|VARIADIC)\s+)?(\w+)\s+/i);
      if (!field) continue;
      parameters.push(field[2]);
      if (/^(OUT|INOUT)$/i.test(field[1] ?? "")) outputs.push(field[2]);
    }
    result.push({ name: m[1], body: m[5], outputs, parameters, offset: m.index! + m[0].indexOf(m[4]) + m[4].length });
  }
  return result;
}
function declarations(body: string) {
  return (mask(body).match(/\bDECLARE\b([\s\S]*?)\bBEGIN\b/i)?.[1] ?? "").split(";").map((field) => field.trim().match(/^(\w+)\s+/)?.[1]).filter((name): name is string => !!name);
}
function afterParentheses(sql: string, start: number) {
  let depth = 0;
  for (let i = start; i < sql.length; i++) {
    if (sql[i] === "(") depth++;
    if (sql[i] === ")" && --depth === 0) return i + 1;
  }
  return sql.length;
}
function aliases(sql: string) {
  const result: { name: string; at: number }[] = [];
  const reserved = /^(WHERE|JOIN|LEFT|RIGHT|FULL|CROSS|INNER|ON|FOR|ORDER|GROUP|LIMIT|OFFSET|UNION|EXCEPT|INTERSECT|HAVING|SET|USING|RETURNING|LOOP|THEN|ELSE|END|AND|OR|IS|INTO|VALUES|FROM|SELECT|WITH|CASE|WHEN)$/i;
  for (const m of sql.matchAll(/\b(?:FROM|JOIN)\s+(?:LATERAL\s+)?(?:[\w.]+|(?=\())/gi)) {
    let end = m.index! + m[0].length;
    while (/\s/.test(sql[end] ?? "") && end < sql.length) end++;
    if (sql[end] === "(") end = afterParentheses(sql, end);
    end += sql.slice(end).match(/^\s*WITH\s+ORDINALITY\b/i)?.[0].length ?? 0;
    const alias = sql.slice(end).match(/^\s*(?:AS\s+)?("[^"]+"|\w+)/i);
    if (!alias) continue;
    const name = alias[1].replaceAll('"', "");
    if (!reserved.test(name)) result.push({ name, at: end + alias[0].lastIndexOf(alias[1]) });
  }
  return result;
}
function aliasClashes(block: Block) {
  const variables = new Set([...declarations(block.body), ...block.parameters, ...block.outputs].map((name) => name.toLowerCase()));
  return aliases(mask(block.body)).filter((alias) => variables.has(alias.name.toLowerCase()));
}
function outputReferences(block: Block) {
  let sql = mask(block.body);
  // INSERT target lists and SET assignment targets name columns unambiguously.
  for (const m of sql.matchAll(/\bINSERT\s+INTO\s+[\w.]+(?:\s+AS\s+\w+)?\s*\(/gi)) {
    const start = m.index! + m[0].length - 1, end = afterParentheses(sql, start);
    sql = sql.slice(0, start) + blank(sql.slice(start, end)) + sql.slice(end);
  }
  sql = sql.replace(/\bSET\s+[\s\S]*?(?=\bWHERE\b|\bRETURNING\b|;|$)/gi, (set) => set.replace(/(\bSET\s+|,\s*)(\w+)(\s*=)/gi, (_, lead: string, name: string, equal: string) => lead + blank(name) + equal));
  const names = new Set(block.outputs.map((name) => name.toLowerCase()));
  return [...sql.matchAll(/\b\w+\b/g)].filter((m) => names.has(m[0].toLowerCase())
    && !/\.\s*$/.test(sql.slice(0, m.index))
    && !/\bAS\s+$/i.test(sql.slice(0, m.index))
    && !/^\s*:=/.test(sql.slice(m.index! + m[0].length)))
    .map((m) => ({ name: m[0], at: m.index! }));
}
function findings(file: string, sql: string) {
  return blocks(sql).flatMap((block) => [
    ...aliasClashes(block).map((hit) => ({ ...hit, kind: "variable/alias" })),
    ...outputReferences(block).map((hit) => ({ ...hit, kind: "unqualified output" })),
  ].map((hit) => `${file}:${sql.slice(0, block.offset + hit.at).split("\n").length} ${block.name}: ${hit.kind} ${hit.name}`));
}

describe("F1 SQL name-clash lexical regression guard (not SQL execution)", () => {
  it("detects the original record-c failure before its SELECT INTO assignment", () => {
    const [block] = blocks("DO $x$ DECLARE c record; BEGIN IF EXISTS(SELECT 1 FROM pg_catalog.pg_class c) THEN NULL; END IF; SELECT x.* INTO c FROM pg_catalog.pg_index x; END; $x$;");
    expect(aliasClashes(block).map((hit) => hit.name)).toEqual(["c"]);
  });
  it("detects AS, derived-table and LATERAL aliases, ignoring strings/comments", () => {
    const [block] = blocks("DO $x$ DECLARE rec record; BEGIN SELECT * FROM (SELECT 1) AS rec; SELECT * FROM LATERAL f(1, g(2)) rec; -- FROM fake rec\n RAISE NOTICE 'FROM fake rec'; END; $x$;");
    expect(aliasClashes(block).map((hit) => hit.name)).toEqual(["rec", "rec"]);
  });
  it("accepts separate record and SQL aliases and assigned record field references", () => {
    const [block] = blocks("DO $x$ DECLARE idx record; BEGIN SELECT c.* INTO idx FROM pg_catalog.pg_class c; IF idx.oid IS NULL THEN NULL; END IF; END; $x$;");
    expect(aliasClashes(block)).toEqual([]);
  });
  it("rejects unqualified RETURNS TABLE names in SQL expressions", () => {
    const [block] = blocks("CREATE OR REPLACE FUNCTION private.bad() RETURNS TABLE(project_id uuid) LANGUAGE plpgsql AS $$ BEGIN RETURN QUERY SELECT project_id FROM public.projects p WHERE project_id=p.id; END; $$;");
    expect(outputReferences(block).map((hit) => hit.name)).toEqual(["project_id", "project_id"]);
  });
  it("also checks explicit OUT parameter names", () => {
    const [block] = blocks("CREATE OR REPLACE FUNCTION private.bad(OUT state text) LANGUAGE plpgsql AS $$ BEGIN SELECT state FROM public.projects p; END; $$;");
    expect(outputReferences(block).map((hit) => hit.name)).toEqual(["state"]);
  });
  it("allows output assignments, qualified expressions, INSERT/SET targets and labels", () => {
    const [block] = blocks("CREATE OR REPLACE FUNCTION private.safe() RETURNS TABLE(state text) LANGUAGE plpgsql AS $$ BEGIN state := 'deleting'; INSERT INTO private.receipts(state) VALUES ('deleting'); UPDATE private.receipts r SET state='purged' WHERE r.state='deleted'; RETURN QUERY SELECT r.state AS state FROM private.receipts r; END; $$;");
    expect(outputReferences(block)).toEqual([]);
  });
  it.each(files)("scans all DO/function/trigger bodies in %s", (file) => {
    expect(findings(file, fs.readFileSync(file, "utf8"))).toEqual([]);
  });
  it("keeps the inventory explicit so an empty/incomplete extraction cannot pass", () => {
    const inventory = files.map((file) => blocks(fs.readFileSync(file, "utf8")));
    expect(inventory.map((blocks) => blocks.length)).toEqual([43, 0, 25]);
    expect(inventory[0].filter((block) => block.name.startsWith("DO "))).toHaveLength(8);
    expect(inventory[2].filter((block) => block.name.startsWith("DO "))).toHaveLength(4);
  });
});
