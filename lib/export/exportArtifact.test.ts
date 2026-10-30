import { describe, expect, it, vi } from "vitest";
import { ExportArtifact, safeExportFilename } from "./exportArtifact";
import type { VerifiedExport } from "./verifyExport";

function setup() {
  let urls = 0;
  const dependencies = {
    createURL: vi.fn((blob: Blob) => { void blob; return `blob:export-${++urls}`; }),
    revokeURL: vi.fn(), download: vi.fn(),
  };
  return { dependencies, manager: new ExportArtifact(dependencies) };
}
const verified = (content = "verified output"): VerifiedExport => ({ blob: new Blob([content], { type: "video/mp4" }), verified: true });

describe("one retained verified download", () => {
  it("reuses the same Blob and URL for repeated download requests", () => {
    const { manager, dependencies } = setup(); const artifact = verified();
    manager.retain(artifact, "Title");
    expect(manager.artifact?.blob).toBe(artifact.blob);
    expect(manager.requestDownload()).toBe(true);
    expect(manager.requestDownload()).toBe(true);
    expect(dependencies.createURL).toHaveBeenCalledTimes(1);
    expect(dependencies.createURL.mock.calls[0][0]).toBe(artifact.blob);
    expect(dependencies.download.mock.calls).toEqual([["blob:export-1", "Title.mp4"], ["blob:export-1", "Title.mp4"]]);
    expect(dependencies.revokeURL).not.toHaveBeenCalled();
  });
  it("revokes each URL exactly once on replacement and repeated discard/unmount cleanup", () => {
    const { manager, dependencies } = setup();
    manager.retain(verified("first verified export"), "First");
    manager.retain(verified("second replacement export"), "Second");
    expect(dependencies.revokeURL.mock.calls).toEqual([["blob:export-1"]]);
    manager.clear(); manager.clear();
    expect(dependencies.revokeURL.mock.calls).toEqual([["blob:export-1"], ["blob:export-2"]]);
    expect(manager.artifact).toBeNull();
    expect(manager.requestDownload()).toBe(false);
  });
  it("rejects an unverified replacement without losing a good artifact", () => {
    const { manager, dependencies } = setup(); const good = verified();
    manager.retain(good, "Good");
    expect(() => manager.retain({ blob: new Blob(["bad"]), verified: false } as unknown as VerifiedExport, "Bad")).toThrow("verification failed");
    expect(manager.artifact?.blob).toBe(good.blob);
    expect(dependencies.createURL).toHaveBeenCalledTimes(1);
    expect(dependencies.revokeURL).not.toHaveBeenCalled();
  });
  it("prevents retention and download when already cancelled", () => {
    const { manager, dependencies } = setup(); const controller = new AbortController(); controller.abort();
    expect(() => manager.retain(verified(), "Title", controller.signal)).toThrow("Export canceled");
    expect(() => manager.requestDownload(controller.signal)).toThrow("Export canceled");
    expect(dependencies.createURL).not.toHaveBeenCalled();
    expect(dependencies.download).not.toHaveBeenCalled();
  });
  it("revokes a newly created URL if cancellation happens before it can be retained", () => {
    const { manager, dependencies } = setup(); const controller = new AbortController();
    dependencies.createURL.mockImplementation(() => { controller.abort(); return "blob:cancelled"; });
    expect(() => manager.retain(verified(), "Title", controller.signal)).toThrow("Export canceled");
    expect(manager.artifact).toBeNull();
    expect(dependencies.revokeURL).toHaveBeenCalledExactlyOnceWith("blob:cancelled");
    expect(dependencies.download).not.toHaveBeenCalled();
  });
  it("keeps a verified artifact available when requesting a download throws", () => {
    const { manager, dependencies } = setup(); const good = verified();
    manager.retain(good, "Title");
    dependencies.download.mockImplementationOnce(() => { throw new Error("local blocked download"); });
    expect(() => manager.requestDownload()).toThrow();
    expect(manager.artifact?.blob).toBe(good.blob);
    expect(manager.requestDownload()).toBe(true);
    expect(dependencies.createURL).toHaveBeenCalledTimes(1);
  });
});

it.each([
  ["", "captioned.mp4"], ["...", "captioned.mp4"], ["CON", "export-CON.mp4"],
  ["LPT1.txt", "export-LPT1.txt.mp4"], ["Video.MP4", "Video.mp4"],
  ["../a/b\\c: d?", ".._a_b_c_ d_.mp4"], ["A\u0000B\nC", "A_B_C.mp4"],
  ["සිංහල English", "සිංහල English.mp4"],
])("uses a safe download filename for %j", (title, name) => {
  expect(safeExportFilename(title)).toBe(name);
});
it("bounds filenames by Unicode code points without splitting supplementary characters", () => {
  const name = safeExportFilename("😀".repeat(120));
  expect(Array.from(name.slice(0, -4))).toHaveLength(100);
  expect(name).not.toContain("\ufffd");
});
