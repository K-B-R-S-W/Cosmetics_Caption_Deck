import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createProjectDocument, type ProjectDocument } from "@/lib/captions/document";
import {
  V18_DOCUMENT_KEYS,
  classifyDocument,
  decodeDocument,
  decodeSaveInput,
  persistedProjection,
} from "./projectDocument";
import { sameDraftReferences } from "./projectSaveCoordinator";

const v17 = createProjectDocument();
const v18: ProjectDocument = { ...v17, version: 18, grade: { exposure: 0.2 } };

describe("caption document v18", () => {
  it("allows exactly the keys the database allows", () => {
    const sql = readFileSync(
      "supabase/migrations/20261217100000_plan2_document_v18.sql",
      "utf8",
    );
    const keys = sql.match(/v18_keys text\[\] := ARRAY\[([^\]]+)\]/)![1];
    expect([...keys.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort()).toEqual(
      [...V18_DOCUMENT_KEYS].sort(),
    );
  });

  it("keeps writing 17 until a v18 field is used", () => {
    expect(persistedProjection(v17).version).toBe(17);
    expect(persistedProjection({ ...v17, version: 18 }).version).toBe(17);
    expect(persistedProjection({ ...v17, grade: undefined }).version).toBe(17);
  });

  it.each(V18_DOCUMENT_KEYS)("writes 18 once %s is present", (key) => {
    const value = key === "layers" ? [] : {};
    expect(persistedProjection({ ...v17, [key]: value }).version).toBe(18);
  });

  it("reads both versions", () => {
    expect(decodeDocument(v17, 17)).toEqual(v17);
    expect(decodeDocument(v18, 18)).toEqual(v18);
    expect(classifyDocument(v18, 18).kind).toBe("current");
  });

  it("rejects v18 keys on a v17 document, unknown keys and wrong types", () => {
    expect(() => decodeDocument({ ...v17, grade: {} }, 17)).toThrow("DOCUMENT_INVALID");
    expect(() => decodeDocument({ ...v18, bogus: 1 }, 18)).toThrow("DOCUMENT_INVALID");
    expect(() => decodeDocument({ ...v18, layers: {} }, 18)).toThrow("DOCUMENT_INVALID");
  });

  it("rejects mismatched and future versions", () => {
    expect(() => decodeDocument(v17, 18)).toThrow("DOCUMENT_UNSUPPORTED");
    expect(() => decodeDocument(v18, 17)).toThrow("DOCUMENT_UNSUPPORTED");
    expect(() => decodeDocument({ ...v17, version: 19 }, 19)).toThrow("DOCUMENT_UNSUPPORTED");
  });

  it("sends the schema version that matches the persisted document", () => {
    const input = (document: ProjectDocument) =>
      decodeSaveInput({
        document,
        documentSchemaVersion: document.version,
        expectedRevision: 1,
        sourceMetadata: {},
        title: "t",
      });
    expect(input(v17).documentSchemaVersion).toBe(17);
    expect(input(v18).documentSchemaVersion).toBe(18);
  });

  it.each(V18_DOCUMENT_KEYS)("treats a change to %s as an unsaved edit", (key) => {
    const draft = { document: v17, title: "t", sourceMetadata: {} };
    const value = key === "layers" ? [] : {};
    expect(
      sameDraftReferences(draft, { ...draft, document: { ...v17, [key]: value } }),
    ).toBe(false);
  });
});
