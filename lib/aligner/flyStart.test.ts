import { describe, expect, it, vi } from "vitest";

import { flyStartFailureCode, startAlignerMachine } from "./flyStart";

const input = {
  app: "caption-deck-aligner",
  machineId: "machine-123",
  token: "fly-secret-token-value",
  timeoutMs: 2_000,
} as const;

function response(status: number): Response {
  return new Response(null, { status });
}

describe("startAlignerMachine", () => {
  it("treats 2xx and already-started 409 as success", async () => {
    for (const status of [200, 201, 204, 409]) {
      const result = await startAlignerMachine(input, {
        fetch: vi.fn().mockResolvedValue(response(status)),
      });
      expect(result.ok).toBe(true);
      expect(result.status).toBe(status);
    }
  });

  it("returns failure for 5xx without throwing", async () => {
    const result = await startAlignerMachine(input, {
      fetch: vi.fn().mockResolvedValue(response(503)),
    });
    expect(result).toEqual({ ok: false, status: 503, reason: "http" });
  });

  it("turns a timeout into a non-throwing result", async () => {
    const timeout = new DOMException("timeout", "TimeoutError");
    const result = await startAlignerMachine(input, {
      fetch: vi.fn().mockRejectedValue(timeout),
    });
    expect(result).toEqual({ ok: false, status: null, reason: "timeout" });
  });

  it("turns a network error into a non-throwing result", async () => {
    const result = await startAlignerMachine(input, {
      fetch: vi.fn().mockRejectedValue(new TypeError("fetch failed")),
    });
    expect(result).toEqual({ ok: false, status: null, reason: "network" });
  });

  it("never returns or logs the token", async () => {
    const result = await startAlignerMachine(input, {
      fetch: vi.fn().mockResolvedValue(response(200)),
    });
    expect(JSON.stringify(result)).not.toContain(input.token);
  });

  it("builds a stable failure code from status or reason", () => {
    expect(flyStartFailureCode({ ok: false, status: 503, reason: "http" })).toBe("HTTP_503");
    expect(flyStartFailureCode({ ok: false, status: null, reason: "timeout" })).toBe("TIMEOUT");
    expect(flyStartFailureCode({ ok: false, status: null, reason: "network" })).toBe("NETWORK");
    expect(flyStartFailureCode({ ok: false, status: null })).toBe("HTTP");
  });
});
