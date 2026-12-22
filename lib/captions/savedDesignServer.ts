import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { resolveSavedDesign, type SavedDesign } from "./design";

export type SavedDesignDto = Readonly<{ id: string; name: string; design: SavedDesign; updatedAt: string }>;
type Row = Readonly<{ id: string; name: string; design: unknown; updated_at: string }>;

/** "unavailable" until the saved designs table has been added to the database. */
export type SavedResult<T> = Readonly<{ data: T } | { error: "unavailable" | "limit" | "failed" }>;

const MISSING = new Set(["PGRST202", "42883", "42P01"]);
const fail = (error: { code?: string; message?: string } | null): SavedResult<never> => ({
  error: error?.code && MISSING.has(error.code) ? "unavailable" : error?.message?.includes("DESIGN_LIMIT") ? "limit" : "failed",
});

const toDto = (row: Row): SavedDesignDto | null => {
  const design = resolveSavedDesign(row.design);
  return design ? { id: row.id, name: row.name, design, updatedAt: row.updated_at } : null;
};

export type SavedDesignRepository = Readonly<{
  list(ownerId: string): Promise<SavedResult<readonly SavedDesignDto[]>>;
  save(ownerId: string, name: string, design: SavedDesign): Promise<SavedResult<SavedDesignDto>>;
  remove(ownerId: string, id: string): Promise<SavedResult<true>>;
}>;

export const savedDesignRepository: SavedDesignRepository = {
  async list(ownerId) {
    const { data, error } = await createAdminClient().rpc("list_saved_designs", { p_owner: ownerId });
    if (error) return fail(error);
    return { data: (data as Row[]).flatMap((row) => toDto(row) ?? []) };
  },
  async save(ownerId, name, design) {
    const { data, error } = await createAdminClient().rpc("save_design", { p_owner: ownerId, p_name: name, p_design: design });
    if (error) return fail(error);
    const dto = toDto((data as Row[])[0]);
    return dto ? { data: dto } : { error: "failed" };
  },
  async remove(ownerId, id) {
    const { error } = await createAdminClient().rpc("delete_saved_design", { p_owner: ownerId, p_id: id });
    return error ? fail(error) : { data: true };
  },
};

export const savedDesignError = (result: SavedResult<unknown>) => {
  const error = "error" in result ? result.error : "failed";
  if (error === "unavailable") return Response.json({ errorCode: "SAVED_DESIGNS_UNAVAILABLE", error: "Saving to your account is not switched on yet." }, { status: 503 });
  if (error === "limit") return Response.json({ errorCode: "SAVED_DESIGN_LIMIT", error: "You can keep up to 50 designs. Delete one first." }, { status: 409 });
  return Response.json({ errorCode: "SAVED_DESIGN_FAILED", error: "Could not reach your saved designs. Try again." }, { status: 500 });
};

