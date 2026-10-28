import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

type Sources = Map<string, string>;
type Resolver = (specifier: string, importer: string) => string | undefined;
function hasDirective(source: string, name: string) {
  const ast = ts.createSourceFile(
    "directive.ts",
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  for (const statement of ast.statements) {
    if (
      !ts.isExpressionStatement(statement) ||
      !ts.isStringLiteral(statement.expression)
    )
      break;
    if (statement.expression.text === name) return true;
  }
  return false;
}
function inspect(sources: Sources, resolve: Resolver) {
  const violations: string[] = [];
  const roots = [...sources]
    .filter(([, s]) => hasDirective(s, "use client"))
    .map(([p]) => p);
  for (const [p, source] of sources) {
    if (
      /NEXT_PUBLIC_[A-Z0-9_]*(?:SERVICE_ROLE|SECRET|PRIVATE_KEY|GEMINI_API_KEY)/.test(
        source,
      )
    )
      violations.push(`public-secret:${p}`);
  }
  for (const root of roots) {
    const seen = new Set<string>();
    const visit = (file: string, chain: string[]) => {
      if (seen.has(file)) return;
      seen.add(file);
      const source = sources.get(file);
      if (source === undefined || hasDirective(source, "use server")) return;
      if (
        [
          "lib/supabase/admin.ts",
          "lib/auth/passwordServer.ts",
          "lib/projects/projectServer.ts",
          "lib/projects/projectHttp.ts",
          "lib/projects/projectPersistenceServer.ts",
          "lib/projects/projectDocumentHttp.ts",
        ].some((suffix) => file.replaceAll("\\", "/").endsWith(suffix))
      ) {
        violations.push(chain.join(" -> "));
        return;
      }
      const ast = ts.createSourceFile(
        file,
        source,
        ts.ScriptTarget.Latest,
        true,
      );
      const follow = (specifier: string) => {
        const result = resolve(specifier, file);
        if (result) visit(result, [...chain, result]);
      };
      for (const statement of ast.statements) {
        if (
          ts.isImportDeclaration(statement) &&
          ts.isStringLiteral(statement.moduleSpecifier)
        ) {
          const clause = statement.importClause;
          if (clause?.isTypeOnly) continue;
          if (
            clause &&
            !clause.name &&
            clause.namedBindings &&
            ts.isNamedImports(clause.namedBindings) &&
            clause.namedBindings.elements.length &&
            clause.namedBindings.elements.every((e) => e.isTypeOnly)
          )
            continue;
          follow(statement.moduleSpecifier.text);
        }
        if (
          ts.isExportDeclaration(statement) &&
          !statement.isTypeOnly &&
          statement.moduleSpecifier &&
          ts.isStringLiteral(statement.moduleSpecifier)
        ) {
          if (
            statement.exportClause &&
            ts.isNamedExports(statement.exportClause) &&
            statement.exportClause.elements.length &&
            statement.exportClause.elements.every((e) => e.isTypeOnly)
          )
            continue;
          follow(statement.moduleSpecifier.text);
        }
      }
      const visitDynamic = (node: ts.Node) => {
        if (
          ts.isCallExpression(node) &&
          node.arguments[0] &&
          ts.isStringLiteral(node.arguments[0]) &&
          (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
            (ts.isIdentifier(node.expression) &&
              node.expression.text === "require"))
        )
          follow(node.arguments[0].text);
        ts.forEachChild(node, visitDynamic);
      };
      visitDynamic(ast);
    };
    visit(root, [root]);
  }
  return { roots, violations };
}

describe("client/server import boundary", () => {
  it("rejects a transitive privileged import (including a dynamic edge)", () => {
    const sources = new Map([
      [
        "client.ts",
        '// comment before directive\n"use client"; import "bridge";',
      ],
      ["bridge.ts", 'export const load = () => import("admin");'],
      ["lib/supabase/admin.ts", 'import "server-only";'],
    ]);
    expect(
      inspect(sources, (s) =>
        s === "bridge" ? "bridge.ts" : "lib/supabase/admin.ts",
      ).violations,
    ).toHaveLength(1);
  });
  it("rejects recovery-server imports from client roots", () => {
    const sources = new Map([
      ["client.ts", '"use client"; import "recovery";'],
      ["lib/auth/passwordServer.ts", 'import "server-only";'],
    ]);
    expect(
      inspect(sources, () => "lib/auth/passwordServer.ts").violations,
    ).toHaveLength(1);
  });
  it.each(["projectServer", "projectHttp"])(
    "rejects project server import %s from client roots",
    (name) => {
      const file = `lib/projects/${name}.ts`;
      expect(
        inspect(
          new Map([
            ["client.ts", '"use client"; import "project";'],
            [file, 'import "server-only";'],
          ]),
          () => file,
        ).violations,
      ).toHaveLength(1);
    },
  );
  it.each(["projectPersistenceServer", "projectDocumentHttp"])(
    "rejects document server import %s from client roots",
    (name) => {
      const file = `lib/projects/${name}.ts`;
      expect(
        inspect(
          new Map([
            ["client.ts", '"use client"; import "document";'],
            [file, fs.readFileSync(file, "utf8")],
          ]),
          () => file,
        ).violations,
      ).toHaveLength(1);
      expect(fs.readFileSync(file, "utf8")).toContain('import "server-only";');
    },
  );
  it("allows the real document transport adapter from a client root", () => {
    const client = "lib/projects/projectPersistenceClient.ts",
      state = "lib/projects/projectState.ts";
    const result = inspect(
      new Map([
        ["client.ts", '"use client"; import "transport";'],
        [client, fs.readFileSync(client, "utf8")],
        [state, fs.readFileSync(state, "utf8")],
      ]),
      (specifier) =>
        specifier === "transport"
          ? client
          : specifier === "./projectState"
            ? state
            : undefined,
    );
    expect(result.roots).toHaveLength(1);
    expect(result.violations).toEqual([]);
    expect(fs.readFileSync(client, "utf8")).not.toMatch(
      /supabase|admin|server-only/,
    );
  });
  it("honors server actions and both forms of type-only import/export", () => {
    const sources = new Map([
      [
        "client.ts",
        '"use client"; import "action"; import type { X } from "admin"; import { type Y } from "admin"; export type { X } from "admin"; export { type Y } from "admin";',
      ],
      ["action.ts", '"use server"; import "admin";'],
      ["lib/supabase/admin.ts", 'import "server-only";'],
    ]);
    expect(
      inspect(sources, (s) =>
        s === "action" ? "action.ts" : "lib/supabase/admin.ts",
      ).violations,
    ).toEqual([]);
  });
  it("rejects public secret variable names without reading an environment file", () => {
    const key = ["NEXT_PUBLIC", "SERVICE_ROLE_KEY"].join("_");
    expect(
      inspect(new Map([["unsafe.ts", `process.env.${key}`]]), () => undefined)
        .violations,
    ).toEqual(["public-secret:unsafe.ts"]);
  });
  it("checks all application client roots using the repository TypeScript resolver", () => {
    const sources: Sources = new Map();
    const walk = (directory: string) => {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const file = path.resolve(directory, entry.name);
        if (entry.isDirectory()) walk(file);
        else if (/\.(?:ts|tsx|js|mjs)$/.test(file) && !/\.test\./.test(file))
          sources.set(file, fs.readFileSync(file, "utf8"));
      }
    };
    ["app", "components", "lib"].forEach(walk);
    const config = ts.readConfigFile("tsconfig.json", ts.sys.readFile);
    const options = ts.parseJsonConfigFileContent(
      config.config,
      ts.sys,
      process.cwd(),
    ).options;
    const result = inspect(sources, (s, p) => {
      const resolved = ts.resolveModuleName(
        s,
        p,
        options,
        ts.sys,
      ).resolvedModule;
      return resolved && path.resolve(resolved.resolvedFileName);
    });
    expect(result.roots.length).toBeGreaterThan(0);
    expect(result.violations).toEqual([]);
  });
});
