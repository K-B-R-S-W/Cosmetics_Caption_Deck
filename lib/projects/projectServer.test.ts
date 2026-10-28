import fs from "node:fs";
import crypto from "node:crypto";
import { beforeEach, describe, it, expect, vi } from "vitest";
import { createClient } from "@/lib/supabase/server";
import { projectRepository, PROJECT_COLUMNS } from "./projectServer";
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const id = "00000000-0000-4000-8000-000000000001";
const row = {
  id,
  title: "Name",
  updated_at: "2026-10-27T12:00:00.123456Z",
  version: 1,
  status: "draft",
  source_metadata: {},
};
const rpc = vi.fn(),
  limit = vi.fn(),
  eq = vi.fn(),
  order = vi.fn(),
  or = vi.fn(),
  select = vi.fn(),
  from = vi.fn();
beforeEach(() => {
  vi.resetAllMocks();
  const q = { eq, order, or, limit };
  eq.mockReturnValue(q);
  order.mockReturnValue(q);
  or.mockReturnValue(q);
  select.mockReturnValue(q);
  from.mockReturnValue({ select });
  limit.mockResolvedValue({ data: [], error: null });
  rpc.mockResolvedValue({ data: [row], error: null });
  vi.mocked(createClient).mockResolvedValue({ from, rpc } as never);
});
describe("session-backed project DAL", () => {
  it("applies fresh owner and explicit projection, stable keyset and one extra row", async () => {
    limit.mockResolvedValue({
      data: [row, { ...row, id: "00000000-0000-4000-8000-000000000002" }],
      error: null,
    });
    const cursor = { id, updatedAt: row.updated_at };
    const result = await projectRepository.list("owner", cursor, 1);
    expect(select).toHaveBeenCalledWith(PROJECT_COLUMNS);
    expect(PROJECT_COLUMNS).not.toMatch(/caption_document|owner_id|cleanup|\*/);
    expect(eq).toHaveBeenCalledWith("owner_id", "owner");
    expect(or).toHaveBeenCalledWith(
      `updated_at.lt.${row.updated_at},and(updated_at.eq.${row.updated_at},id.gt.${id})`,
    );
    expect(order.mock.calls).toEqual([
      ["updated_at", { ascending: false }],
      ["id", { ascending: true }],
    ]);
    expect(limit).toHaveBeenCalledWith(2);
    expect(result.projects).toHaveLength(1);
    expect(result.hasMore).toBe(true);
    expect(result.nextCursor).toBeTruthy();
  });
  it("does not equate outage with empty list", async () => {
    limit.mockResolvedValue({ data: null, error: { message: "private" } });
    await expect(
      projectRepository.list("owner", null, 20),
    ).rejects.toMatchObject({ code: "BACKEND_FAILURE" });
  });
  it("returns a genuine empty page without cursor", async () =>
    expect(await projectRepository.list("owner", null, 20)).toEqual({
      projects: [],
      hasMore: false,
      nextCursor: null,
    }));
  it("calls only create/rename RPCs with no owner/document argument", async () => {
    await projectRepository.create("Name");
    await projectRepository.rename(id, 1, "Renamed");
    expect(rpc.mock.calls).toEqual([
      ["create_owned_project", { p_title: "Name" }],
      [
        "rename_owned_project",
        { p_project_id: id, p_expected_revision: 1, p_title: "Renamed" },
      ],
    ]);
    expect(from).not.toHaveBeenCalled();
  });
  it.each(["VALIDATION", "NOT_FOUND", "REVISION_CONFLICT", "LIMIT_REACHED"])(
    "maps exact RPC enum %s",
    async (code) => {
      rpc.mockResolvedValue({
        data: null,
        error: { message: `PROJECT_${code}` },
      });
      await expect(
        projectRepository.rename(id, 1, "Name"),
      ).rejects.toMatchObject({ code });
    },
  );
  it.each(["private sql diagnostic", "prefix PROJECT_NOT_FOUND suffix"])(
    "does not expose arbitrary provider text",
    async (message) => {
      rpc.mockResolvedValue({ data: null, error: { message } });
      await expect(projectRepository.create("Name")).rejects.toMatchObject({
        code: "BACKEND_FAILURE",
      });
    },
  );
  it("rejects malformed RPC result", async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    await expect(projectRepository.create("Name")).rejects.toMatchObject({
      code: "BACKEND_FAILURE",
    });
  });
});

describe("Duplicate DAL", () => {
  it("sends only the owned source ID and trusts the server-derived summary", async () => {
    rpc.mockResolvedValue({
      data: [{ ...row, title: "Name (copy)" }],
      error: null,
    });
    expect((await projectRepository.duplicate(id)).title).toBe("Name (copy)");
    expect(rpc).toHaveBeenCalledExactlyOnceWith("duplicate_owned_project", {
      p_project_id: id,
    });
    expect(from).not.toHaveBeenCalled();
  });
  it.each([
    "NOT_FOUND",
    "LIMIT_REACHED",
    "PROJECT_UNSUPPORTED",
    "BACKEND_FAILURE",
  ])("maps Duplicate %s", async (code) => {
    rpc.mockResolvedValue({
      data: null,
      error: {
        message:
          code === "PROJECT_UNSUPPORTED"
            ? code
            : code === "BACKEND_FAILURE"
              ? "private diagnostic"
              : "PROJECT_" + code,
      },
    });
    await expect(projectRepository.duplicate(id)).rejects.toMatchObject({
      code,
    });
  });
  it("signed-out RPC denial is a safe not-found result", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { message: "PROJECT_NOT_FOUND" },
    });
    await expect(projectRepository.duplicate(id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
  it.each([null, [], [row, row], [{ ...row, version: 0 }]])(
    "rejects a malformed Duplicate result: %j",
    async (data) => {
      rpc.mockResolvedValue({ data, error: null });
      await expect(projectRepository.duplicate(id)).rejects.toMatchObject({
        code: "BACKEND_FAILURE",
      });
    },
  );
});

describe("offline Duplicate migration contract (not SQL execution)", () => {
  const sql = fs
    .readFileSync(
      "supabase/migrations/20261028100000_phase5_stage_d_project_duplicate.sql",
      "utf8",
    )
    .replaceAll("\r\n", "\n");
  const verification = fs.readFileSync(
    "supabase/verification/phase5_stage_d_duplicate_readonly.sql",
    "utf8",
  );
  it("uses the supplied filename, bounded table lock and only the new function pair", () => {
    expect(sql).toContain("SET LOCAL lock_timeout = '5s'");
    expect(sql).toContain(
      "LOCK TABLE public.projects IN SHARE ROW EXCLUSIVE MODE",
    );
    expect(
      [...sql.matchAll(/CREATE OR REPLACE FUNCTION\s+([\w.]+)/g)].map(
        (m) => m[1],
      ),
    ).toEqual([
      "project_private.duplicate_owned_project",
      "public.duplicate_owned_project",
    ]);
    expect(sql).not.toMatch(
      /ALTER DEFAULT PRIVILEGES|ON ALL FUNCTIONS|GRANT (?:SELECT|INSERT|UPDATE|DELETE)|ALTER TABLE|CREATE TABLE|DROP /i,
    );
  });
  it("orders ownership before cap and source validation and shares create's owner lock", () => {
    const body = sql.slice(sql.indexOf("DECLARE owner_uid"));
    const markers = [
      "IF owner_uid IS NULL",
      "pg_advisory_xact_lock",
      "FOR SHARE",
      "IF NOT FOUND",
      ">= 100",
      "PROJECT_UNSUPPORTED",
      "RETURN QUERY INSERT",
    ];
    const positions = markers.map((marker) => body.indexOf(marker));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(body).toContain(
      "pg_catalog.hashtextextended(owner_uid::text, 5371)",
    );
    expect(body).toContain("p.id=p_project_id AND p.owner_id=owner_uid");
    expect(body).toContain("p.owner_id=owner_uid");
  });
  it("copies only the reviewed fields and bounds sentinel/current sources", () => {
    expect(sql).toContain(
      "source_row.caption_document='{}'::jsonb AND source_row.document_schema_version IS NULL",
    );
    expect(sql).toContain("source_row.document_schema_version=17");
    expect(sql).toContain("source_row.caption_document->'version'='17'::jsonb");
    expect(sql).toContain("2097152");
    expect(sql).toContain("IF NOT COALESCE(");
    expect(sql).toContain("source_row.source_metadata,1,'draft',NULL");
    const insert = sql.slice(
      sql.indexOf("RETURN QUERY INSERT"),
      sql.indexOf("$duplicate$;"),
    );
    expect(insert).not.toMatch(
      /jobs|cleanup|accounting|created_at|updated_at\s*\)/,
    );
    expect(sql).toContain("pg_catalog.char_length(source_row.title)<=113");
    expect(sql).toContain("pg_catalog.left(source_row.title,113)");
    expect(sql).toContain("pg_catalog.rtrim");
  });
  it("uses exact function grants and the reviewed definer/invoker and owner", () => {
    expect(sql).toContain(
      "LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''",
    );
    expect(sql).toContain("LANGUAGE sql SECURITY INVOKER SET search_path = ''");
    for (const schema of ["public", "project_private"]) {
      const sig = schema + ".duplicate_owned_project(uuid)";
      expect(sql).toContain("ALTER FUNCTION " + sig + " OWNER TO postgres");
      expect(sql).toContain(
        "REVOKE ALL ON FUNCTION " + sig + " FROM PUBLIC, anon, authenticated",
      );
      expect(sql).toContain(
        "GRANT EXECUTE ON FUNCTION " + sig + " TO authenticated",
      );
    }
    expect((sql.match(/GRANT EXECUTE ON FUNCTION/g) ?? []).length).toBe(2);
    expect(sql).not.toMatch(/IF[^;]*CASE/i);
  });
  it("fingerprints all six existing RPC bodies in migration and read-only verification", () => {
    let count = 0;
    for (const file of [
      "supabase/migrations/20261027113758_phase5_stage_c_project_mutations.sql",
      "supabase/migrations/20261028002144_phase5_stage_d_project_save.sql",
    ]) {
      const source = fs.readFileSync(file, "utf8").replaceAll("\r\n", "\n");
      for (const m of source.matchAll(
        /CREATE OR REPLACE FUNCTION\s+([\w.]+)\(([\s\S]*?)\)\s*RETURNS[\s\S]*?AS\s+(\$\w+\$)([\s\S]*?)\3;/g,
      )) {
        const hash = crypto.createHash("md5").update(m[4]).digest("hex");
        expect(sql).toContain(hash);
        expect(verification).toContain(hash);
        count++;
      }
    }
    expect(count).toBe(6);
    expect(verification).not.toMatch(
      /^\s*(?:INSERT|UPDATE|DELETE|CREATE|ALTER|GRANT|REVOKE|DO)\b/im,
    );
    expect(verification).toContain("public.duplicate_owned_project(uuid)");
    expect(verification).toContain(
      "project_private.duplicate_owned_project(uuid)",
    );
    expect(verification).toContain("unexpected_private_execute");
    expect(verification).toContain("direct_writes_denied");
  });
});
