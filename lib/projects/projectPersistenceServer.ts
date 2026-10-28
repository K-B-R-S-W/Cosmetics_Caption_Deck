import { decodeSavedSourceIdentity } from "@/lib/media/sourceIdentity";
import "server-only";
import { createClient } from "@/lib/supabase/server";
import { isUuid, projectSummary } from "./projectState";
import {
  classifyDocument,
  decodeSaveInput,
  DocumentError,
  parseSourceMetadata,
  type ProjectSnapshot,
  type SaveInput,
  type SaveReceipt,
} from "./projectDocument";

export const DOCUMENT_COLUMNS =
  "id,title,caption_document,document_schema_version,version,source_metadata,source_fingerprint,updated_at,status";
export function documentRpcError(error: { message?: string } | null): void {
  if (!error) return;
  const codes = {
    PROJECT_NOT_FOUND: "PROJECT_NOT_FOUND",
    PROJECT_VALIDATION: "VALIDATION",
    PROJECT_REVISION_CONFLICT: "REVISION_CONFLICT",
    PROJECT_REVISION_OVERFLOW: "REVISION_OVERFLOW",
    PROJECT_DOCUMENT_TOO_LARGE: "DOCUMENT_TOO_LARGE",
    PROJECT_DOCUMENT_INVALID: "DOCUMENT_INVALID",
  } as const;
  const message = error.message;
  throw new DocumentError(
    message && Object.hasOwn(codes, message)
      ? codes[message as keyof typeof codes]
      : "BACKEND_FAILURE",
  );
}
export const projectPersistenceRepository = {
  async load(id: string, ownerId: string): Promise<ProjectSnapshot> {
    if (!isUuid(id) || !ownerId) throw new DocumentError("PROJECT_NOT_FOUND");
    const client = await createClient();
    const { data, error } = await client
      .from("projects")
      .select(DOCUMENT_COLUMNS)
      .eq("id", id)
      .eq("owner_id", ownerId)
      .maybeSingle();
    if (error) throw new DocumentError("BACKEND_FAILURE");
    if (!data) throw new DocumentError("PROJECT_NOT_FOUND");
    try {
      const summary = projectSummary(data);
      if (summary.id !== id) throw new DocumentError("BACKEND_FAILURE");
      const classification = classifyDocument(
        data.caption_document,
        data.document_schema_version,
      );
      // Malformed metadata is not silently discarded or reflected as raw data.
      const sourceMetadata = parseSourceMetadata(data.source_metadata);
      return {
        id: summary.id,
        title: summary.title,
        revision: summary.revision,
        sourceMetadata,
        sourceFingerprint: decodeSavedSourceIdentity(data.source_fingerprint),
        updatedAt: summary.updatedAt,
        status: summary.status,
        ...classification,
      };
    } catch (error) {
      if (error instanceof DocumentError && error.code === "BACKEND_FAILURE")
        throw error;
      throw new DocumentError("BACKEND_FAILURE");
    }
  },
  async save(id: string, input: SaveInput): Promise<SaveReceipt> {
    if (!isUuid(id)) throw new DocumentError("PROJECT_NOT_FOUND");
    const value = decodeSaveInput(input);
    const client = await createClient();
    const { data, error } = await client.rpc(Object.hasOwn(value, "sourceFingerprint") ? "save_owned_project_v2" : "save_owned_project", {
      p_project_id: id,
      p_expected_revision: value.expectedRevision,
      p_document: value.document,
      p_document_schema_version: value.documentSchemaVersion,
      p_title: value.title,
      p_source_metadata: value.sourceMetadata,
      ...(Object.hasOwn(value, "sourceFingerprint") ? { p_source_fingerprint: value.sourceFingerprint } : {}),
    });
    documentRpcError(error);
    if (!Array.isArray(data) || data.length !== 1)
      throw new DocumentError("BACKEND_FAILURE");
    const row = data[0];
    if (
      !row ||
      !Number.isInteger(row.revision) ||
      row.revision < 1 ||
      row.revision > 2147483647 ||
      typeof row.updated_at !== "string" ||
      !Number.isFinite(Date.parse(row.updated_at)) ||
      typeof row.changed !== "boolean" ||
      row.revision !== value.expectedRevision + (row.changed ? 1 : 0)
    )
      throw new DocumentError("BACKEND_FAILURE");
    return {
      revision: row.revision,
      updatedAt: row.updated_at,
      changed: row.changed,
    };
  },
};
export type ProjectPersistenceRepository = typeof projectPersistenceRepository;
