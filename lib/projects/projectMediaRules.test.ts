import { describe, expect, it } from "vitest";
import { cutoffFor, keyBelongsTo, mediaKey, projectLifecycle, projectPrefix, thumbKey, warnCutoffFor } from "./projectMediaRules";

const OWNER = "11111111-1111-4111-8111-111111111111";
const PROJECT = "22222222-2222-4222-8222-222222222222";
const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2026-12-20T12:00:00Z");
const ago = (days: number, extraMs = 0) => new Date(now.getTime() - days * DAY - extraMs);

describe("project lifecycle", () => {
  it("is active until day 11, warns from day 11, and expires at day 14", () => {
    expect(projectLifecycle(ago(0), now)).toEqual({ state: "active", daysLeft: 14 });
    expect(projectLifecycle(ago(10, DAY - 1), now)).toEqual({ state: "active", daysLeft: 4 });
    expect(projectLifecycle(ago(11), now)).toEqual({ state: "warning", daysLeft: 3 });
    expect(projectLifecycle(ago(13, DAY - 1), now)).toEqual({ state: "warning", daysLeft: 1 });
    expect(projectLifecycle(ago(14), now)).toEqual({ state: "expired", daysLeft: 0 });
    expect(projectLifecycle(ago(400), now).state).toBe("expired");
  });
  it("treats a date in the future as just opened", () => {
    expect(projectLifecycle(new Date(now.getTime() + DAY), now)).toEqual({ state: "active", daysLeft: 14 });
  });
  it("gives cutoffs that match the states", () => {
    expect(cutoffFor(now).getTime()).toBe(ago(14).getTime());
    expect(warnCutoffFor(now).getTime()).toBe(ago(11).getTime());
  });
});

describe("object keys", () => {
  it("keeps every object under its project's prefix", () => {
    expect(mediaKey(OWNER, PROJECT, "abc", "video/quicktime")).toBe(`${projectPrefix(OWNER, PROJECT)}video-abc.mov`);
    expect(thumbKey(OWNER, PROJECT, "abc")).toBe(`${projectPrefix(OWNER, PROJECT)}thumb-abc.jpg`);
  });
  it("refuses keys from another project, another owner, or with path tricks", () => {
    const own = mediaKey(OWNER, PROJECT, "abc", "video/mp4");
    expect(keyBelongsTo(own, OWNER, PROJECT)).toBe(true);
    expect(keyBelongsTo(own, OWNER, "33333333-3333-4333-8333-333333333333")).toBe(false);
    expect(keyBelongsTo(own, "44444444-4444-4444-8444-444444444444", PROJECT)).toBe(false);
    expect(keyBelongsTo(`${projectPrefix(OWNER, PROJECT)}../other/video.mp4`, OWNER, PROJECT)).toBe(false);
    expect(keyBelongsTo(42, OWNER, PROJECT)).toBe(false);
  });
});
