import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const APPLICATION_ROOTS = ["app", "components", "lib"];
const FORBIDDEN = /supabase-auth-stub|AUTH_STUB_|54329/;

function sourceFiles(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(absolute);
    return /\.(?:ts|tsx|js|jsx|mjs)$/.test(entry.name) ? [absolute] : [];
  });
}

describe("offline Auth stub boundary", () => {
  it("is unreachable from production application modules", () => {
    const references = APPLICATION_ROOTS.flatMap((root) => sourceFiles(root))
      .filter((file) => !file.endsWith("authStubBoundary.test.ts"))
      .filter((file) => FORBIDDEN.test(fs.readFileSync(file, "utf8")));

    expect(references).toEqual([]);
  });
});
