import { describe, expect, it } from "vitest";

import {
  bitrateForExport,
  computeExportDimensions,
  estimateExportBytes,
  exportResolutionAvailable,
  parseStoredExportSettings,
} from "./exportOptions";

describe("MP4 export sizing and quality", () => {
  it("keeps Original and scales 1080p/720p by the short side for either orientation", () => {
    expect(computeExportDimensions(1081, 1921, "original")).toEqual({
      width: 1082, height: 1922, scale: 1,
    });
    expect(computeExportDimensions(2160, 3840, "1080p")).toEqual({
      width: 1080, height: 1920, scale: 0.5,
    });
    expect(computeExportDimensions(3840, 2160, "720p")).toEqual({
      width: 1280, height: 720, scale: 1 / 3,
    });
  });

  it("never offers an upscale while Original remains available", () => {
    expect(exportResolutionAvailable(720, 1280, "original")).toBe(true);
    expect(exportResolutionAvailable(720, 1280, "1080p")).toBe(false);
    expect(exportResolutionAvailable(720, 1280, "720p")).toBe(true);
  });

  it("scales the documented 12/8/4 Mbps tiers by pixel count", () => {
    expect(bitrateForExport(1080, 1920, "high")).toBe(12_000_000);
    expect(bitrateForExport(1080, 1920, "medium")).toBe(8_000_000);
    expect(bitrateForExport(1080, 1920, "low")).toBe(4_000_000);
    expect(bitrateForExport(720, 1280, "high")).toBe(5_333_333);
  });

  it("estimates video plus a 192 kbps audio allowance for the actual duration", () => {
    expect(estimateExportBytes(1080, 1920, 60, "medium")).toBe(61_440_000);
  });

  it("uses defaults for malformed storage and accepts known choices", () => {
    expect(parseStoredExportSettings("bad")).toEqual({ resolution: "original", quality: "high" });
    expect(parseStoredExportSettings(JSON.stringify({ resolution: "720p", quality: "low" })))
      .toEqual({ resolution: "720p", quality: "low" });
    expect(parseStoredExportSettings(JSON.stringify({ resolution: "4k", quality: "high" })))
      .toEqual({ resolution: "original", quality: "high" });
  });
});
