import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  ALIGNER_MAX_SKEW_SECONDS,
  ALIGNER_SIGNATURE_HEADER,
  ALIGNER_TIMESTAMP_HEADER,
  pathOnly,
  sha256Hex,
  signAlignerRequest,
  verifyAlignerRequest,
} from "./signing";

type Vector = Readonly<{
  name: string;
  timestamp: number;
  method: string;
  path: string;
  body: string;
  expectedSignature: string;
}>;

const fixture = JSON.parse(
  fs.readFileSync(
    path.resolve("workers/aligner/tests/fixtures/signing_vectors.json"),
    "utf8",
  ),
) as Readonly<{
  secret: string;
  maxSkewSeconds: number;
  vectors: Vector[];
}>;

function vector(name: string): Vector {
  const found = fixture.vectors.find((item) => item.name === name);
  if (!found) throw new Error(`missing vector ${name}`);
  return found;
}

describe("aligner request signing", () => {
  it("matches every fixed worker vector", () => {
    expect(fixture.maxSkewSeconds).toBe(ALIGNER_MAX_SKEW_SECONDS);
    for (const item of fixture.vectors) {
      const signed = signAlignerRequest(
        fixture.secret,
        item.method,
        item.path,
        item.body,
        item.timestamp,
      );
      expect(signed.signature, item.name).toBe(item.expectedSignature);
      expect(signed.timestamp).toBe(String(item.timestamp));
      expect(verifyAlignerRequest({
        secret: fixture.secret,
        method: item.method,
        path: item.path,
        rawBody: item.body,
        timestamp: signed.timestamp,
        signature: signed.signature,
        nowSeconds: item.timestamp,
      })).toEqual({ ok: true });
    }
  });

  it("rejects tampered body, path and method", () => {
    const item = vector("complete");
    const signed = signAlignerRequest(
      fixture.secret,
      item.method,
      item.path,
      item.body,
      item.timestamp,
    );
    for (const change of [
      { method: "GET", path: item.path, rawBody: item.body },
      { method: item.method, path: "/api/internal/aligner/fail", rawBody: item.body },
      { method: item.method, path: item.path, rawBody: `${item.body} ` },
    ]) {
      expect(verifyAlignerRequest({
        secret: fixture.secret,
        ...change,
        timestamp: signed.timestamp,
        signature: signed.signature,
        nowSeconds: item.timestamp,
      })).toEqual({ ok: false, reason: "signature_mismatch" });
    }
  });

  it("rejects timestamps more than 300 seconds off", () => {
    const item = vector("claim");
    const signed = signAlignerRequest(
      fixture.secret,
      item.method,
      item.path,
      item.body,
      item.timestamp,
    );
    for (const skew of [301, -301, 3_600]) {
      expect(verifyAlignerRequest({
        secret: fixture.secret,
        method: item.method,
        path: item.path,
        rawBody: item.body,
        timestamp: signed.timestamp,
        signature: signed.signature,
        nowSeconds: item.timestamp + skew,
      })).toEqual({ ok: false, reason: "timestamp_out_of_range" });
    }
  });

  it("accepts the exact 300 second boundary", () => {
    const item = vector("claim");
    const signed = signAlignerRequest(
      fixture.secret,
      item.method,
      item.path,
      item.body,
      item.timestamp,
    );
    expect(verifyAlignerRequest({
      secret: fixture.secret,
      method: item.method,
      path: item.path,
      rawBody: item.body,
      timestamp: signed.timestamp,
      signature: signed.signature,
      nowSeconds: item.timestamp + 300,
    })).toEqual({ ok: true });
  });

  it("rejects bad or missing headers", () => {
    const item = vector("claim");
    const signed = signAlignerRequest(
      fixture.secret,
      item.method,
      item.path,
      item.body,
      item.timestamp,
    );
    expect(verifyAlignerRequest({
      secret: fixture.secret,
      method: item.method,
      path: item.path,
      rawBody: item.body,
      timestamp: null,
      signature: signed.signature,
      nowSeconds: item.timestamp,
    })).toEqual({ ok: false, reason: "missing_headers" });
    expect(verifyAlignerRequest({
      secret: fixture.secret,
      method: item.method,
      path: item.path,
      rawBody: item.body,
      timestamp: "soon",
      signature: signed.signature,
      nowSeconds: item.timestamp,
    })).toEqual({ ok: false, reason: "invalid_timestamp" });
    for (const signature of ["zz", "0".repeat(63), "0".repeat(65)]) {
      expect(verifyAlignerRequest({
        secret: fixture.secret,
        method: item.method,
        path: item.path,
        rawBody: item.body,
        timestamp: signed.timestamp,
        signature,
        nowSeconds: item.timestamp,
      })).toEqual({ ok: false, reason: "invalid_signature_format" });
    }
  });

  it("uses the URL path only and hashes raw bytes", () => {
    expect(pathOnly("https://example.com/api/internal/aligner/claim?token=secret")).toBe(
      "/api/internal/aligner/claim",
    );
    expect(sha256Hex("{}")).toBe(sha256Hex(new TextEncoder().encode("{}")));
    expect(ALIGNER_TIMESTAMP_HEADER).toBe("X-Aligner-Timestamp");
    expect(ALIGNER_SIGNATURE_HEADER).toBe("X-Aligner-Signature");
  });
});
