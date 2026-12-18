import { describe, expect, it } from "vitest";
import { DEFAULT_EXPORT_SETTINGS, exportExtension, exportKeyColor, parseStoredExportSettings, KEY_COLORS } from "./exportOptions";
import { safeExportFilename } from "./exportArtifact";

describe("captions-only export settings", () => {
  it("is a normal MP4 video unless told otherwise", () => {
    expect(exportKeyColor(DEFAULT_EXPORT_SETTINGS)).toBeNull();
    expect(exportExtension(DEFAULT_EXPORT_SETTINGS)).toBe("mp4");
  });
  it("gives green, blue and the chosen custom colour, and falls back safely", () => {
    expect(exportKeyColor({ ...DEFAULT_EXPORT_SETTINGS, kind: "green" })).toBe(KEY_COLORS.green);
    expect(exportKeyColor({ ...DEFAULT_EXPORT_SETTINGS, kind: "blue" })).toBe(KEY_COLORS.blue);
    expect(exportKeyColor({ ...DEFAULT_EXPORT_SETTINGS, kind: "custom", keyColor: "#123456" })).toBe("#123456");
    expect(exportKeyColor({ ...DEFAULT_EXPORT_SETTINGS, kind: "custom", keyColor: "red; drop" })).toBe("#FF00FF");
    expect(exportKeyColor({ ...DEFAULT_EXPORT_SETTINGS, kind: "transparent" })).toBeNull();
  });
  it("transparent is WebM, the rest MP4", () => {
    expect(exportExtension({ ...DEFAULT_EXPORT_SETTINGS, kind: "transparent" })).toBe("webm");
    expect(exportExtension({ ...DEFAULT_EXPORT_SETTINGS, kind: "green" })).toBe("mp4");
  });
  it("still reads settings saved before these existed", () => {
    expect(parseStoredExportSettings(JSON.stringify({ resolution: "720p", quality: "low" }))).toEqual({ resolution: "720p", quality: "low" });
  });
  it("reads and cleans the new fields", () => {
    expect(parseStoredExportSettings(JSON.stringify({ resolution: "original", quality: "high", kind: "blue", withSound: true, keyColor: "#abcdef" })))
      .toEqual({ resolution: "original", quality: "high", kind: "blue", withSound: true, keyColor: "#abcdef" });
    expect(parseStoredExportSettings(JSON.stringify({ resolution: "original", quality: "high", kind: "nonsense", keyColor: "javascript:1", withSound: "yes" })))
      .toEqual({ resolution: "original", quality: "high" });
  });
});

describe("file names", () => {
  it("uses the right extension and a suffix", () => {
    expect(safeExportFilename("My video", "webm", "-transparent")).toBe("My video-transparent.webm");
    expect(safeExportFilename("My video.webm", "webm")).toBe("My video.webm");
    expect(safeExportFilename("My video", "mp4", "-greenscreen")).toBe("My video-greenscreen.mp4");
    expect(safeExportFilename("My video")).toBe("My video.mp4");
  });
});
