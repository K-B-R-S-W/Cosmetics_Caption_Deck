import "server-only";
import { createClient } from "@/lib/supabase/server";
import { deletionReceipt, deletionRpcError } from "./projectDeletion";
export const projectDeletionRepository = {
  async remove(id: string, revision: number) {
    const client = await createClient();
    const { data, error } = await client.rpc("delete_owned_project", {
      p_project_id: id,
      p_expected_revision: revision,
    });
    deletionRpcError(error);
    return deletionReceipt(data);
  },
  async status(id: string) {
    const client = await createClient();
    const { data, error } = await client.rpc("project_deletion_status", {
      p_project_id: id,
    });
    deletionRpcError(error);
    return deletionReceipt(data);
  },
};
