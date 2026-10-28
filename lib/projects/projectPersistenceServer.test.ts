import { beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@/lib/supabase/server";
import { createProjectDocument } from "@/lib/captions/document";
import { DOCUMENT_BYTES, decodeSaveInput } from "./projectDocument";
import {
  DOCUMENT_COLUMNS,
  documentRpcError,
  projectPersistenceRepository as repo,
} from "./projectPersistenceServer";
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const id = "00000000-0000-4000-8000-000000000001";
const time = "2026-10-28T00:00:00.123456Z";
const row = {
  id,
  title: "Title",
  version: 1,
  updated_at: time,
  source_metadata: {},
  status: "draft",
  caption_document: {},
  document_schema_version: null,
};
const rpc = vi.fn(),
  single = vi.fn(),
  eq = vi.fn(),
  select = vi.fn(),
  from = vi.fn();
const input = () =>
  decodeSaveInput({
    expectedRevision: 1,
    document: createProjectDocument(),
    documentSchemaVersion: 17,
    title: "Title",
    sourceMetadata: {},
  });
beforeEach(() => {
  vi.resetAllMocks();
  const query = { eq, maybeSingle: single };
  eq.mockReturnValue(query);
  select.mockReturnValue(query);
  from.mockReturnValue({ select });
  single.mockResolvedValue({ data: row, error: null });
  rpc.mockResolvedValue({
    data: [{ revision: 2, updated_at: time, changed: true }],
    error: null,
  });
  vi.mocked(createClient).mockResolvedValue({ from, rpc } as never);
});
describe("owned session load and exact save RPC", () => {
  it("uses one explicit full lookup with independent owner and id predicates", async () => {
    expect(await repo.load(id, "A")).toMatchObject({
      id,
      kind: "empty",
      revision: 1,
    });
    expect(from).toHaveBeenCalledExactlyOnceWith("projects");
    expect(select).toHaveBeenCalledExactlyOnceWith(DOCUMENT_COLUMNS);
    expect(DOCUMENT_COLUMNS).toBe(
      "id,title,caption_document,document_schema_version,version,source_metadata,source_fingerprint,updated_at,status",
    );
    expect(eq.mock.calls).toEqual([
      ["id", id],
      ["owner_id", "A"],
    ]);
    expect(single).toHaveBeenCalledTimes(1);
    expect(rpc).not.toHaveBeenCalled();
  });
  it.each(["A", "B"])(
    "missing and foreign rows yield identical NOT_FOUND for owner %s",
    async (owner) => {
      single.mockResolvedValue({ data: null, error: null });
      await expect(repo.load(id, owner)).rejects.toMatchObject({
        code: "PROJECT_NOT_FOUND",
      });
      expect(eq).toHaveBeenCalledWith("owner_id", owner);
    },
  );
  it("rejects malformed id before lookup and distinguishes outages from empty", async () => {
    await expect(repo.load("bad", "A")).rejects.toMatchObject({
      code: "PROJECT_NOT_FOUND",
    });
    expect(from).not.toHaveBeenCalled();
    single.mockResolvedValue({
      data: null,
      error: { message: "private caption diagnostic" },
    });
    await expect(repo.load(id, "A")).rejects.toMatchObject({
      code: "BACKEND_FAILURE",
    });
  });
  it("returns supported current and intentionally empty current documents without writes", async () => {
    single.mockResolvedValue({
      data: {
        ...row,
        caption_document: createProjectDocument(),
        document_schema_version: 17,
      },
      error: null,
    });
    expect(await repo.load(id, "A")).toMatchObject({
      kind: "current",
      document: createProjectDocument(),
    });
    expect(rpc).not.toHaveBeenCalled();
  });
  it.each([
    [16, { version: 16 }],
    [18, { version: 18 }],
    [null, { version: 17 }],
    [16, createProjectDocument()],
    [17, { version: 17 }],
    [17, []],
    [17, { ...createProjectDocument(), cues: "x".repeat(DOCUMENT_BYTES) }],
  ])(
    "returns readonly with no document for schema %s",
    async (schema, document) => {
      single.mockResolvedValue({
        data: {
          ...row,
          caption_document: document,
          document_schema_version: schema,
        },
        error: null,
      });
      const result = await repo.load(id, "A");
      expect(["unsupported", "invalid"]).toContain(result.kind);
      expect(result).not.toHaveProperty("document");
      expect(rpc).not.toHaveBeenCalled();
    },
  );
  it.each([
    { source_metadata: { path: "/private" } },
    { version: 0 },
    { status: "other" },
    { id: "bad" },
  ])("rejects malformed envelope %#", async (patch) => {
    single.mockResolvedValue({ data: { ...row, ...patch }, error: null });
    await expect(repo.load(id, "A")).rejects.toMatchObject({
      code: "BACKEND_FAILURE",
    });
  });
  it("sends exactly the six parameters to the public save RPC, with no owner/media state", async () => {
    const value = input();
    expect(await repo.save(id, value)).toEqual({
      revision: 2,
      updatedAt: time,
      changed: true,
    });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("save_owned_project", {
      p_project_id: id,
      p_expected_revision: 1,
      p_document: value.document,
      p_document_schema_version: 17,
      p_title: "Title",
      p_source_metadata: {},
    });
    expect(from).not.toHaveBeenCalled();
    rpc.mockResolvedValue({
      data: [{ revision: 1, updated_at: time, changed: false }],
      error: null,
    });
    expect(await repo.save(id, value)).toEqual({
      revision: 1,
      updatedAt: time,
      changed: false,
    });
  });
  it.each([
    ["PROJECT_NOT_FOUND", "PROJECT_NOT_FOUND"],
    ["PROJECT_VALIDATION", "VALIDATION"],
    ["PROJECT_REVISION_CONFLICT", "REVISION_CONFLICT"],
    ["PROJECT_REVISION_OVERFLOW", "REVISION_OVERFLOW"],
    ["PROJECT_DOCUMENT_TOO_LARGE", "DOCUMENT_TOO_LARGE"],
    ["PROJECT_DOCUMENT_INVALID", "DOCUMENT_INVALID"],
    ["prefix PROJECT_NOT_FOUND", "BACKEND_FAILURE"],
    ["PROJECT_DOCUMENT_UNSUPPORTED", "BACKEND_FAILURE"],
    ["private diagnostic", "BACKEND_FAILURE"],
  ])("maps only exact SQL message %s", async (message, code) => {
    expect(() => documentRpcError({ message })).toThrow(code);
    rpc.mockResolvedValue({ data: null, error: { message } });
    await expect(repo.save(id, input())).rejects.toMatchObject({ code });
  });
  it.each([
    null,
    [],
    [{}],
    [{ revision: 99, updated_at: time, changed: true }],
    [{ revision: 2, updated_at: "bad", changed: true }],
  ])("rejects malformed RPC return %#", async (data) => {
    rpc.mockResolvedValue({ data, error: null });
    await expect(repo.save(id, input())).rejects.toMatchObject({
      code: "BACKEND_FAILURE",
    });
  });
});

const sourceIdentityFixture = { version: "v1" as const, size: 100, lastModified: 1, duration: 10, width: 1920, height: 1080, rotation: 0 as const, videoCodec: "avc", audioCodec: "aac", sampleSha256: "a".repeat(64) };

describe("owned source identity transport", () => {
  it.each([null, sourceIdentityFixture, {version:"future"}])("returns only the owned validated identity %#", async source_fingerprint => {
    single.mockResolvedValue({data:{...row,source_fingerprint},error:null});
    expect((await repo.load(id,"A")).sourceFingerprint).toEqual(source_fingerprint?.version === "v1" ? sourceIdentityFixture : null);
    expect(eq).toHaveBeenCalledWith("owner_id","A");
  });
  it("rejects malformed current saved identity without leaking it", async () => {
    single.mockResolvedValue({data:{...row,source_fingerprint:{version:"v1", private:"diagnostic"}},error:null});
    await expect(repo.load(id,"A")).rejects.toMatchObject({code:"BACKEND_FAILURE"});
  });
  it.each([null, sourceIdentityFixture])("uses the exact v2 RPC only with an explicit binding field %#", async sourceFingerprint => {
    await repo.save(id,{...input(),sourceFingerprint});
    expect(rpc).toHaveBeenCalledExactlyOnceWith("save_owned_project_v2",{
      p_project_id:id,p_expected_revision:1,p_document:input().document,p_document_schema_version:17,p_title:"Title",p_source_metadata:{},p_source_fingerprint:sourceFingerprint,
    });
  });
});
