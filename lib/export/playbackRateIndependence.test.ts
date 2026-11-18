import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { EDITOR_PLAYBACK_RATES } from "@/lib/media/playbackRate";

describe("MP4 export independence from the editor playback rate", () => {
  it("never reads a playback rate while rendering frame by frame", () => {
    const source = fs.readFileSync(
      path.resolve("lib/export/mediabunnyExporter.ts"),
      "utf8",
    );
    expect(source).not.toMatch(/playbackRate|preservesPitch/);
    expect(source).toMatch(/paintFrame\([\s\S]*?sample\.timestamp/);
  });

  it("keeps the editor speeds out of export options", () => {
    const source = fs.readFileSync(
      path.resolve("lib/export/mediabunnyExporter.ts"),
      "utf8",
    );
    const options = source.slice(
      source.indexOf("export interface ExportOptions"),
      source.indexOf("export async function exportCaptionedMp4"),
    );
    expect(options).not.toMatch(/playbackRate|rate/);
    expect([...EDITOR_PLAYBACK_RATES]).toEqual([0.25, 0.5, 0.75, 1]);
  });
});
