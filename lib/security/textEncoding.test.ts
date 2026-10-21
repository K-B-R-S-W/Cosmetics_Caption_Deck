import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const TEXT_EXTENSIONS = new Set([
  ".cjs",
  ".css",
  ".example",
  ".html",
  ".js",
  ".json",
  ".jsx",
  ".md",
  ".mjs",
  ".sql",
  ".svg",
  ".toml",
  ".ts",
  ".tsx",
  ".txt",
  ".yaml",
  ".yml",
]);

const MOJIBAKE_PREFIXES = [
  ["UTF-8 punctuation decoded as Windows-1252", "\u00e2\u20ac"],
  ["UTF-8 arrow decoded as Windows-1252", "\u00e2\u2020"],
  ["UTF-8 symbol decoded as Windows-1252", "\u00e2\u0153"],
  ["UTF-8 middle dot decoded as Windows-1252", "\u00c2\u00b7"],
  ["UTF-8 Latin text decoded as Windows-1252", "\u00c3"],
  ["UTF-8 emoji decoded as Windows-1252", "\u00f0\u0178"],
  ["UTF-8 Sinhala decoded as Windows-1252", "\u00e0\u00b6"],
  ["UTF-8 Sinhala marks decoded as Windows-1252", "\u00e0\u00b7"],
  ["Unicode replacement character", "\ufffd"],
] as const;

const ALLOWED_SEQUENCES_BY_FILE = new Map<string, ReadonlySet<string>>([
  // These analysis artifacts intentionally enumerate every printable Latin-1
  // cmap key, including the literal U+00C3 glyph that is otherwise suspicious.
  [
    "Test/evidence/glyph-sheets/FM-Abhaya-84ef1150b4bd.html",
    new Set(["\u00c3"]),
  ],
  ["data/fonts/legacy-font-inventory.json", new Set(["\u00c3"])],
]);

function trackedTextFiles(): string[] {
  return execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
    .split("\0")
    .filter(Boolean)
    .filter((file) => TEXT_EXTENSIONS.has(path.extname(file).toLowerCase()));
}

describe("tracked text encoding", () => {
  it("contains neither UTF-8 BOMs nor common mojibake sequences", () => {
    const failures: string[] = [];

    for (const file of trackedTextFiles()) {
      const bytes = fs.readFileSync(file);
      if (bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))) {
        failures.push(`${file}: UTF-8 BOM`);
      }

      const contents = bytes.toString("utf8");
      for (const [label, sequence] of MOJIBAKE_PREFIXES) {
        if (
          contents.includes(sequence) &&
          !ALLOWED_SEQUENCES_BY_FILE.get(file)?.has(sequence)
        ) {
          failures.push(`${file}: ${label}`);
        }
      }
    }

    expect(failures).toEqual([]);
  });
});
