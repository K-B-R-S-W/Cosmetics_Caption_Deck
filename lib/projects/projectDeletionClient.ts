import type { DeletionReceipt } from "./projectDeletion";
import { isUuid, parseRevision } from "./projectState";

export type DeleteFailure = "not-found" | "conflict" | "retryable" | "failed" | "invalid" | "signed-out";
export type DeleteOutcome = { kind: "deleted"; receipt: DeletionReceipt } | { kind: DeleteFailure };
export type UnavailableReason = "checking" | "deleted" | "not-found";
export const deleteMessages: Record<DeleteFailure, string> = {
  "not-found": "This project is no longer available.",
  conflict: "This project changed elsewhere. Refresh and try again.",
  retryable: "Couldn't connect. Check your connection and try again.",
  failed: "Couldn't delete this project. Please try again later or contact an admin.",
  invalid: "Couldn't delete this project. Refresh and try again, or contact an admin.",
  "signed-out": "Sign in again before deleting this project.",
};
function receipt(value: unknown): DeletionReceipt | null {
  if (!value || typeof value !== "object") return null;
  const r = value as DeletionReceipt;
  if (!["deleting", "deleted", "purged"].includes(r.state) || typeof r.purgeAfter !== "string" || !Number.isFinite(Date.parse(r.purgeAfter))) return null;
  try { parseRevision(r.revision); } catch { return null; }
  return { state: r.state, revision: r.revision, purgeAfter: r.purgeAfter };
}
const endpoint = (id: string) => `/api/projects/${encodeURIComponent(id)}`;
export async function deleteProject(id: string, expectedRevision: number, signal?: AbortSignal): Promise<DeleteOutcome> {
  if (!isUuid(id)) return { kind: "not-found" };
  try { parseRevision(expectedRevision); } catch { return { kind: "invalid" }; }
  try {
    const response = await fetch(endpoint(id), { method: "DELETE", body: JSON.stringify({ expectedRevision }), headers: { "Content-Type": "application/json", Accept: "application/json" }, credentials: "same-origin", cache: "no-store", signal });
    if (response.status === 401) return { kind: "signed-out" };
    if (response.status === 404) return { kind: "not-found" };
    if (response.status === 409) return { kind: "conflict" };
    if (response.status === 503) return { kind: "retryable" };
    if (response.status !== 200 && response.status !== 202) return { kind: response.status === 400 ? "invalid" : "failed" };
    const result = receipt(await response.json());
    return result ? { kind: "deleted", receipt: result } : { kind: "retryable" };
  } catch { return { kind: "retryable" }; }
}
// A failed/foreign/missing receipt never confirms deletion or authorizes handle erasure.
export async function classifyUnavailableProject(id: string, signal?: AbortSignal): Promise<Exclude<UnavailableReason, "checking">> {
  if (!isUuid(id)) return "not-found";
  try {
    const response = await fetch(`${endpoint(id)}/deletion`, { credentials: "same-origin", cache: "no-store", signal });
    return response.ok && receipt(await response.json()) ? "deleted" : "not-found";
  } catch { return "not-found"; }
}
