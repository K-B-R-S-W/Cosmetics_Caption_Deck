import { describe, expect, it } from "vitest";
import { deriveProjectActivity, parseActivityResponse } from "./projectActivity";

describe("project activity", () => {
  it("is ready once a project has a caption", () => {
    expect(deriveProjectActivity([{ id: "a", firstCueId: "cue-1" }], [])).toEqual({ a: "ready" });
  });
  it("is empty without captions", () => {
    expect(deriveProjectActivity([{ id: "a", firstCueId: null }], [])).toEqual({ a: "empty" });
  });
  it("is generating while a job runs, even if older captions exist", () => {
    expect(deriveProjectActivity([{ id: "a", firstCueId: "cue-1" }], ["a"])).toEqual({ a: "generating" });
  });
  it("ignores jobs for projects that are not listed", () => {
    expect(deriveProjectActivity([], ["gone"])).toEqual({});
  });
  it("accepts only well-formed responses", () => {
    expect(parseActivityResponse({ activity: { a: "ready" } })).toEqual({ a: "ready" });
    expect(parseActivityResponse({ activity: { a: "exploded" } })).toBeNull();
    expect(parseActivityResponse({ activity: [] })).toBeNull();
    expect(parseActivityResponse(null)).toBeNull();
  });
});
