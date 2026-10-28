import { describe, it, expect } from "vitest";
import {
  ProjectError,
  parseTitle,
  parseRevision,
  parseLimit,
  parseCursor,
  encodeCursor,
  sourceSummary,
  projectSummary,
  DEFAULT_PROJECT_TITLE,
} from "./projectState";
const id = "00000000-0000-4000-8000-000000000001";
describe("project inputs and safe summary", () => {
  it.each([
    ["\u0dc3\u0dd2\u0d82\u0dc4\u0dbd", "\u0dc3\u0dd2\u0d82\u0dc4\u0dbd"],
    ["\u{1f600}", "\u{1f600}"],
    ["a\u0301", "a\u0301"],
    ["  Name  ", "Name"],
    ["\u00a0Name\u00a0", "Name"],
    ["\u2003Name\u3000", "Name"],
    ["\ufeffName\ufeff", "Name"],
  ])(
    "uses shared SQL horizontal trim without Unicode normalization: %s",
    (value, expected) => expect(parseTitle(value)).toBe(expected),
  );
  it.each([
    "",
    " \u00a0 ",
    "\tname",
    "name\n",
    "a\rb",
    "a\u2028b",
    "a\u2029b",
    "\u2003",
    "a\u0085b",
    "a\u0000b",
    "a".repeat(121),
    [],
    null,
    42,
  ])("rejects title %j", (v) => expect(() => parseTitle(v)).toThrow());
  it("counts Unicode code points, not UTF-16 units or graphemes", () => {
    expect(parseTitle("\u{1f600}".repeat(120))).toHaveLength(240);
    expect(() => parseTitle("a\u0301".repeat(61))).toThrow();
    expect(parseTitle(undefined, true)).toBe(DEFAULT_PROJECT_TITLE);
    expect(() => parseTitle(undefined)).toThrow();
  });
  it.each([0, -1, 1.5, 2147483648, "1", null, NaN])(
    "rejects revision %j",
    (v) => expect(() => parseRevision(v)).toThrow(),
  );
  it("allows integer boundary revisions", () => {
    expect(parseRevision(1)).toBe(1);
    expect(parseRevision(2147483647)).toBe(2147483647);
  });
  it.each(["0", "51", "-1", "1.5", "01", "100000", ""])(
    "rejects page limit %s",
    (v) => expect(() => parseLimit(v)).toThrow(),
  );
  it("defaults and bounds paging", () => {
    expect(parseLimit(null)).toBe(20);
    expect(parseLimit("50")).toBe(50);
    expect(parseCursor(null)).toBeNull();
  });
  it.each([
    "2026-02-30T12:00:00Z",
    "2026-01-01T24:00:00Z",
    "2026-01-01T12:00:00Z),id.neq.x",
  ])("rejects invalid or filter-injected cursor timestamp %s", (updatedAt) => {
    expect(() => parseCursor(encodeCursor({ id, updatedAt }))).toThrow();
  });
  it("round trips microsecond keyset without rounding timestamps", () => {
    const c = { id, updatedAt: "2026-10-27T12:00:00.123456+00:00" };
    expect(parseCursor(encodeCursor(c))).toEqual(c);
  });
  it.each([
    "",
    "!",
    "a".repeat(513),
    btoa("{}"),
    btoa(JSON.stringify({ id, updatedAt: "garbage" })),
    btoa(JSON.stringify({ id, updatedAt: "2026-10-27T12:00:00Z", extra: 1 })),
  ])("rejects cursor %s", (c) => expect(() => parseCursor(c)).toThrow());
  it("omits paths, unknown keys, invalid numeric metadata", () => {
    expect(
      sourceSummary({
        fileName: "https://private.invalid/x",
        duration: Infinity,
        width: -1,
        height: 4.5,
        container: "secret",
        audio_path: "private",
      }),
    ).toEqual({});
    expect(
      sourceSummary({
        fileName: "\u0dc3\u0dd2\u0d82\u0dc4\u0dbd.mp4",
        duration: 1.2,
        width: 1920,
        height: 1080,
        container: "video/mp4",
        extra: "secret",
      }),
    ).toEqual({
      fileName: "\u0dc3\u0dd2\u0d82\u0dc4\u0dbd.mp4",
      duration: 1.2,
      width: 1920,
      height: 1080,
      container: "video/mp4",
    });
  });
  it("never returns unselected or raw private fields", () => {
    expect(
      projectSummary({
        id,
        title: "Name",
        updated_at: "2026-10-27T12:00:00Z",
        version: 2,
        status: "draft",
        source_metadata: {},
        caption_document: { private: true },
        owner_id: "private",
      }),
    ).toEqual({
      id,
      title: "Name",
      updatedAt: "2026-10-27T12:00:00Z",
      revision: 2,
      status: "draft",
      source: {},
    });
  });
  it.each([
    {},
    null,
    {
      id,
      title: "Name",
      version: 0,
      status: "ready",
      updated_at: "2026-10-27T12:00:00Z",
    },
  ])("rejects corrupt stored row %j", (r) =>
    expect(() => projectSummary(r)).toThrow(),
  );
});

it("has bounded generic Duplicate unsupported copy", () => {
  expect(new ProjectError("PROJECT_UNSUPPORTED").message).toBe(
    "This project's content can't be duplicated.",
  );
});
