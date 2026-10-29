import { describe, it, expect } from "vitest";
import { deletionReceipt, deletionRpcError } from "./projectDeletion";
import { projectFailure } from "./projectHttp";
const receipt = {
  state: "deleting",
  revision: 2,
  purge_after: "2026-10-29T10:00:00Z",
};
describe("safe deletion contract", () => {
  it.each(["deleting", "deleted", "purged"])(
    "projects only safe receipt %s",
    (state) => {
      expect(
        deletionReceipt([
          { ...receipt, state, title: "secret", caption_document: "secret" },
        ]),
      ).toEqual({ state, revision: 2, purgeAfter: receipt.purge_after });
    },
  );
  it.each([
    null,
    [],
    [receipt, receipt],
    [{ ...receipt, revision: 0 }],
    [{ ...receipt, state: "active" }],
    [{ ...receipt, purge_after: "bad" }],
  ])("rejects malformed receipt %#", (data) =>
    expect(() => deletionReceipt(data)).toThrow(),
  );
  it.each([
    ["PROJECT_NOT_FOUND", 404, "PROJECT_NOT_FOUND"],
    ["PROJECT_VALIDATION", 400, "VALIDATION"],
    ["PROJECT_REVISION_CONFLICT", 409, "REVISION_CONFLICT"],
    ["PROJECT_REVISION_OVERFLOW", 409, "PROJECT_REVISION_OVERFLOW"],
    ["PROJECT_DELETE_JOB_LIMIT", 409, "PROJECT_DELETE_JOB_LIMIT"],
    ["PROJECT_DELETE_OWNER_DRIFT", 500, "PROJECT_DELETE_OWNER_DRIFT"],
    ["PROJECT_DELETE_USAGE_DRIFT", 500, "PROJECT_DELETE_USAGE_DRIFT"],
    ["PROJECT_DELETE_COMPLETION_DRIFT", 500, "PROJECT_DELETE_COMPLETION_DRIFT"],
    ["private diagnostics", 503, "BACKEND_FAILURE"],
  ])("maps %s safely", async (message, status, code) => {
    try {
      deletionRpcError({ message });
      throw new Error("expected failure");
    } catch (error) {
      const response = projectFailure(error);
      expect(response.status).toBe(status);
      const body = await response.json();
      expect(body.errorCode).toBe(code);
      expect(JSON.stringify(body)).not.toContain("private diagnostics");
      if (
        status === 500 ||
        String(code).startsWith("PROJECT_DELETE") ||
        code === "PROJECT_REVISION_OVERFLOW"
      )
        expect(body.retryable).toBe(false);
      if (status === 503) expect(body.retryable).toBe(true);
    }
  });
  it.each(["55P03", "57014", "40001", "40P01"])(
    "fails closed with retryable 503 for %s",
    (code) => {
      expect(() => deletionRpcError({ code })).toThrow("unavailable");
    },
  );
});
