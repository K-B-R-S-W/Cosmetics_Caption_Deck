import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const secretPatterns: ReadonlyArray<{
  name: string;
  pattern: RegExp;
  isSecret?: (match: RegExpExecArray) => boolean;
}> = [
  { name: "Gemini API key", pattern: /AIza[0-9A-Za-z_-]{30,}/g },
  {
    name: "JWT-like credential",
    pattern: /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
  },
  {
    name: "private key",
    pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g,
  },
  {
    name: "credential-bearing database URL",
    pattern: /(?:postgres(?:ql)?):\/\/[^\s:/@]+:([^\s<>"'${}@]+)@[^\s<>"']+/g,
    isSecret: (match) => !/(?:your|example|placeholder|password)/i.test(match[1]),
  },
];

function trackedFiles(): string[] {
  return execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
    .split("\0")
    .filter(Boolean);
}

describe("tracked secret regression guard", () => {
  it("does not track real environment files", () => {
    const prohibited = trackedFiles().filter((file) => {
      const name = path.basename(file);
      return name === ".env" || (name.startsWith(".env.") && name !== ".env.example");
    });

    expect(prohibited, `Tracked environment files: ${prohibited.join(", ")}`).toEqual([]);
  });

  it("does not contain high-confidence credential patterns", () => {
    const findings: string[] = [];

    for (const file of trackedFiles()) {
      let contents: Buffer;
      try {
        contents = fs.readFileSync(file);
      } catch {
        continue;
      }

      if (contents.includes(0)) continue;
      const lines = contents.toString("utf8").split(/\r?\n/);
      lines.forEach((line, index) => {
        for (const { name, pattern, isSecret } of secretPatterns) {
          pattern.lastIndex = 0;
          const match = pattern.exec(line);
          if (match && (!isSecret || isSecret(match))) {
            findings.push(`${file}:${index + 1}:${name}`);
          }
        }
      });
    }

    expect(findings, `Secret-like tracked content:\n${findings.join("\n")}`).toEqual([]);
  });
});
