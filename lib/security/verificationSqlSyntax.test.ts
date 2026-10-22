import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const verificationDirectory = path.resolve(process.cwd(), "supabase/verification");
const qualifiedSqlConstruct =
  /\bpg_catalog\.(?:coalesce|nullif|greatest|least)\s*\(/giu;

function verificationFiles(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return verificationFiles(entryPath);
    return entry.isFile() ? [entryPath] : [];
  });
}

describe("Supabase verification SQL syntax", () => {
  it("does not qualify SQL conditional constructs as pg_catalog functions", () => {
    const violations = verificationFiles(verificationDirectory).flatMap((file) => {
      const sql = fs.readFileSync(file, "utf8");
      return Array.from(sql.matchAll(qualifiedSqlConstruct), (match) => ({
        file: path.relative(process.cwd(), file),
        construct: match[0],
      }));
    });

    expect(violations).toEqual([]);
  });
});
