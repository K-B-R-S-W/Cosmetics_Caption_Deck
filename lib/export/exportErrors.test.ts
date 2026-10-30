import { describe, expect, it } from "vitest";
import { EXPORT_ERROR_MESSAGES, ExportError, exportAwait, safeExportError } from "./exportErrors";

describe("safe export errors", () => {
  it.each(Object.keys(EXPORT_ERROR_MESSAGES) as Array<keyof typeof EXPORT_ERROR_MESSAGES>)("preserves stable %s vocabulary", code => {
    const error = safeExportError(new ExportError(code));
    expect(error.code).toBe(code);
    expect(error.message).toBe(EXPORT_ERROR_MESSAGES[code]);
    expect(error.cause).toBeUndefined();
  });
  it.each([new Error("out of memory: private caption"), new RangeError("Array buffer allocation failed"),
    new DOMException("private filename", "QuotaExceededError")])("classifies catchable resource failures without exposing causes", error => {
    expect(safeExportError(error)).toMatchObject({ code: "OUT_OF_MEMORY", message: EXPORT_ERROR_MESSAGES.OUT_OF_MEMORY });
    expect(JSON.stringify(safeExportError(error))).not.toContain("private");
  });
  it("hides unknown failures and prioritizes cancellation", () => {
    expect(safeExportError(new Error("private URL and caption"))).toMatchObject({ code: "EXPORT_FAILED" });
    const controller = new AbortController(); controller.abort();
    expect(safeExportError(new ExportError("OUT_OF_MEMORY"), controller.signal).code).toBe("CANCELLED");
  });
  it("checks cancellation before calling and after resolving an operation", async () => {
    const controller = new AbortController(); controller.abort();
    let called = false;
    await expect(exportAwait(async () => { called = true; }, controller.signal)).rejects.toMatchObject({ code: "CANCELLED" });
    expect(called).toBe(false);
    const next = new AbortController();
    await expect(exportAwait(async () => { next.abort(); return "late"; }, next.signal)).rejects.toMatchObject({ code: "CANCELLED" });
  });
  it("preserves the actionable verification timeout code while cancellation takes precedence", () => {
    const error = new ExportError("VERIFICATION_TIMEOUT");
    expect(safeExportError(error)).toBe(error);
    expect(error.message).toContain("Try again");
    expect(error.message).toContain("720p/Medium");
    const controller = new AbortController(); controller.abort();
    expect(safeExportError(error, controller.signal).code).toBe("CANCELLED");
  });
});
