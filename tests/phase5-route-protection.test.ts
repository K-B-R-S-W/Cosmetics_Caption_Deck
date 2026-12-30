import {
  createProjectDelete,
  createProjectPatch,
} from "@/app/api/projects/[projectId]/route";
import { createDeletionGet } from "@/app/api/projects/[projectId]/deletion/route";
import { createProjectDuplicate } from "@/app/api/projects/[projectId]/duplicate/route";
import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  requireVerifiedUser,
  AuthenticationRequiredError,
} from "@/lib/auth/session";
import { DocumentError } from "@/lib/projects/projectDocument";
import { createProjectDocument } from "@/lib/captions/document";
import { projectPersistenceRepository } from "@/lib/projects/projectPersistenceServer";
import EditorPage, { dynamic } from "@/app/editor/page";
import { POST as disabledExecutor } from "@/app/api/transcribe/executor/route";
import { withVerifiedUser } from "@/lib/auth/routeHandler";
import { guardedDocument } from "@/lib/projects/projectDocumentHttp";
import { PROJECT_HEADERS } from "@/lib/projects/projectHttp";

vi.mock("next/server", async (original) => ({ ...(await original<object>()), after: vi.fn() }));
vi.mock("@/lib/auth/session", async (original) => ({
  ...(await original<typeof import("@/lib/auth/session")>()),
  requireVerifiedUser: vi.fn(),
}));
vi.mock("@/lib/projects/projectPersistenceServer", () => ({
  projectPersistenceRepository: { load: vi.fn() },
}));
vi.mock("@/components/editor/EditorClient", () => ({
  EditorClient: () => null,
}));
vi.mock("next/navigation", () => ({
  redirect: (target: string) => {
    throw new Error(`REDIRECT:${target}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
const projectId = "00000000-0000-4000-8000-000000000001";
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireVerifiedUser).mockResolvedValue({
    id: "owner",
    email: "owner@example.invalid",
  } as Awaited<ReturnType<typeof requireVerifiedUser>>);
  vi.mocked(projectPersistenceRepository.load).mockResolvedValue({
    id: projectId,
    title: "Owned",
    revision: 1,
    sourceMetadata: {},
    status: "draft",
    updatedAt: "2026-10-28T00:00:00Z",
    kind: "empty",
    document: createProjectDocument(),
  });
});
describe("editor page boundary integration", () => {
  it("redirects anon before project lookup without relying on proxy", async () => {
    vi.mocked(requireVerifiedUser).mockRejectedValue(
      new AuthenticationRequiredError(),
    );
    await expect(
      EditorPage({ searchParams: Promise.resolve({ project: projectId }) }),
    ).rejects.toThrow("REDIRECT:/login?next=%2Feditor%3Fproject%3D");
    expect(projectPersistenceRepository.load).not.toHaveBeenCalled();
  });
  it.each(["missing", "foreign"])(
    "returns the same not-found outcome for %s",
    async () => {
      vi.mocked(projectPersistenceRepository.load).mockRejectedValue(
        new DocumentError("PROJECT_NOT_FOUND"),
      );
      await expect(
        EditorPage({ searchParams: Promise.resolve({ project: projectId }) }),
      ).rejects.toThrow(/^NOT_FOUND$/);
    },
  );
  it("passes only an owned project to the client and verifies the user once", async () => {
    const element = await EditorPage({
      searchParams: Promise.resolve({ project: projectId }),
    });
    expect(element.props).toMatchObject({
      projectId,
      userEmail: "owner@example.invalid",
    });
    expect(projectPersistenceRepository.load).toHaveBeenCalledExactlyOnceWith(
      projectId,
      "owner",
    );
    expect(requireVerifiedUser).toHaveBeenCalledTimes(1);
    expect(dynamic).toBe("force-dynamic");
  });
  it("preserves the no-project shell without a project lookup", async () => {
    expect(
      (await EditorPage({ searchParams: Promise.resolve({}) })).props.projectId,
    ).toBeUndefined();
    expect(projectPersistenceRepository.load).not.toHaveBeenCalled();
  });
  it("denies ambiguous project parameters", async () => {
    await expect(
      EditorPage({
        searchParams: Promise.resolve({ project: [projectId, "foreign"] }),
      }),
    ).rejects.toThrow(/^NOT_FOUND$/);
  });
  it("propagates backend failure rather than falsely reporting missing ownership", async () => {
    vi.mocked(projectPersistenceRepository.load).mockRejectedValue(
      new Error("PROJECT_LOOKUP_FAILED"),
    );
    await expect(
      EditorPage({ searchParams: Promise.resolve({ project: projectId }) }),
    ).rejects.toThrow(/^PROJECT_LOOKUP_FAILED$/);
  });
});
describe("current API boundary contracts", () => {
  it("keeps every active route export behind its verified-user factory", () => {
    const routes: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(file);
        else if (entry.name === "route.ts") routes.push(file);
      }
    };
    walk("app/api");
    expect(routes).toHaveLength(30);
    expect(routes.map(file=>file.replaceAll("\\","/"))).toEqual(expect.arrayContaining(["app/api/user-fonts/route.ts","app/api/user-fonts/[hash]/route.ts"]));
    expect(routes.map((file) => file.replaceAll("\\", "/"))).toContain("app/api/settings/provider-key/route.ts");
    expect(routes.map((file) => file.replaceAll("\\", "/"))).toContain(
      "app/api/projects/[projectId]/deletion/route.ts",
    );
    for (const file of routes.filter(
      (p) => !p.replaceAll("\\", "/").includes("/transcribe/executor/"),
    )) {
      const source = fs.readFileSync(file, "utf8");
      if (file.replaceAll("\\", "/").includes("/api/internal/aligner/")) {
        expect(source, file).toContain("readAlignerBody");
        expect(source, file).toContain("alignerConfig");
        expect(source, file).toMatch(/export const POST = create\w+Post\(\)/);
        expect(source, file).not.toContain("withVerifiedUser");
        continue;
      }
      if (file.replaceAll("\\", "/").includes("/api/internal/cleanup/")) {
        // Called by the scheduler with a shared secret, not by a signed-in person.
        expect(source, file).toContain("authorized(request.headers.get(\"authorization\"), secret())");
        expect(source, file).toContain("process.env.CRON_SECRET");
        expect(source, file).toContain("timingSafeEqual");
        expect(source, file).toMatch(/export const GET = create\w+Get\(\)/);
        expect(source, file).not.toMatch(/export const (POST|PUT|PATCH|DELETE)/);
        expect(source, file).not.toContain("withVerifiedUser");
        // Nothing runs before the secret is checked.
        expect(source.indexOf("authorized(")).toBeLessThan(source.indexOf("await run()"));
        continue;
      }
      if (file.replaceAll("\\", "/").endsWith("/document/route.ts")) {
        expect(source, file).toContain("return guardedDocument");
        expect(source, file).toMatch(/export const GET = createDocumentGET/);
        expect(source, file).toMatch(/export const PUT = createDocumentPUT/);
        const guard = fs.readFileSync(
          "lib/projects/projectDocumentHttp.ts",
          "utf8",
        );
        expect(guard).toContain("return projectHandler<C>");
        continue;
      }
      if (file.replaceAll("\\", "/").includes("/api/projects/")) {
        expect(source, file).toContain("return projectHandler");
        expect(source, file).toMatch(
          /export const (?:GET|POST|PATCH|DELETE) = create/,
        );
        // Check every method, including DELETE alongside PATCH on one route.
        for (const [, method] of source.matchAll(
          /export const (GET|POST|PATCH|PUT|DELETE)\s*=/g,
        ))
          expect(source, `${file}:${method}`).toMatch(
            new RegExp(`export const ${method} = create\\w+\\(\\)`),
          );
        const guard = fs.readFileSync("lib/projects/projectHttp.ts", "utf8");
        expect(guard).toContain("withVerifiedUser<C>(handler, verify)");
        expect(guard).toContain("await verified(request, context)");
        continue;
      }
      expect(source, file).toContain("withVerifiedUser");
      expect(source, file).toMatch(/return withVerifiedUser/);
      expect(source, file).toMatch(
        /export const (?:GET|POST|PATCH|DELETE) = create/,
      );
    }
  });
  it.each([true, false])(
    "API responses are not cached (authenticated=%s)",
    async (authenticated) => {
      if (!authenticated)
        vi.mocked(requireVerifiedUser).mockRejectedValue(
          new AuthenticationRequiredError(),
        );
      const work = vi.fn(() => Response.json({ safe: true }));
      const response = await withVerifiedUser(work)(
        new Request("https://offline.invalid/api/private"),
      );
      expect(response.status).toBe(authenticated ? 200 : 401);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(work).toHaveBeenCalledTimes(authenticated ? 1 : 0);
    },
  );
  it("keeps the old executor disabled without auth or model work", async () => {
    const response = await disabledExecutor();
    expect([403, 410]).toContain(response.status);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({
      errorCode: "SPIKE_EXECUTOR_DISABLED",
    });
    expect(requireVerifiedUser).not.toHaveBeenCalled();
  });
  it.each([true, false])(
    "document header contract is applied after verified auth (authenticated=%s)",
    async (authenticated) => {
      if (!authenticated)
        vi.mocked(requireVerifiedUser).mockRejectedValue(
          new AuthenticationRequiredError(),
        );
      const work = vi.fn(async () => Response.json({ safe: true }));
      const response = await guardedDocument(work)(
        new Request("https://offline.invalid/api/projects/id/document"),
      );
      expect(response.status).toBe(authenticated ? 200 : 401);
      for (const [name, value] of Object.entries(PROJECT_HEADERS))
        expect(response.headers.get(name)).toBe(value);
      expect(work).toHaveBeenCalledTimes(authenticated ? 1 : 0);
    },
  );
});

describe("recovery page boundary declarations", () => {
  it.each([
    "app/forgot-password/page.tsx",
    "app/auth/continue/page.tsx",
    "app/auth/set-password/page.tsx",
    "app/auth/link-error/page.tsx",
  ])("keeps %s dynamic and unindexed", async (file) => {
    const page = await import(/* @vite-ignore */ path.resolve(file));
    expect(page.dynamic).toBe("force-dynamic");
    expect(page.metadata.robots).toEqual({ index: false, follow: false });
  });
  it("keeps token input server-rendered and set-password guarded without changing the API inventory", () => {
    const confirmation = fs.readFileSync("app/auth/continue/page.tsx", "utf8");
    expect(confirmation).not.toMatch(/["']use client["']/);
    expect(confirmation).toContain('action="/auth/confirm"');
    expect(confirmation).not.toContain("verifyLink(");
    const setup = fs.readFileSync("app/auth/set-password/page.tsx", "utf8");
    expect(setup).toContain('requirePageUser("/auth/set-password")');
  });
});

it("Duplicate denies anon before touching the DAL and adds no-store headers", async () => {
  const duplicate = vi.fn();
  vi.mocked(requireVerifiedUser).mockRejectedValue(
    new AuthenticationRequiredError(),
  );
  const response = await createProjectDuplicate({ duplicate })(
    new Request("https://offline.invalid/api/projects/bad/duplicate", {
      method: "POST",
    }),
    { params: Promise.resolve({ projectId: "bad" }) },
  );
  expect(response.status).toBe(401);
  expect(duplicate).not.toHaveBeenCalled();
  for (const [name, value] of Object.entries(PROJECT_HEADERS))
    expect(response.headers.get(name)).toBe(value);
});

// The same runtime matrix covers existing mutations and both F2 methods.
const projectMethods = ["PATCH", "POST", "DELETE", "GET"] as const;
const boundaryWork = () =>
  vi.fn(async () => ({
    state: "deleting" as const,
    revision: 2,
    purgeAfter: "2026-10-29T10:00:00Z",
    id: projectId,
    title: "Title",
    updatedAt: "2026-10-29T10:00:00Z",
    status: "draft" as const,
    source: {},
  }));
function projectBoundary(
  method: (typeof projectMethods)[number],
  work: ReturnType<typeof boundaryWork>,
) {
  if (method === "GET")
    return createDeletionGet({ status: work, remove: vi.fn() });
  if (method === "DELETE")
    return createProjectDelete({ remove: work, status: vi.fn() });
  if (method === "POST") return createProjectDuplicate({ duplicate: work });
  return createProjectPatch({ rename: work, create: vi.fn(), list: vi.fn() });
}
function boundaryRequest(
  method: (typeof projectMethods)[number],
  headers: Record<string, string>,
) {
  return new Request(
    `https://offline.invalid/api/projects/${projectId}${method === "GET" ? "/deletion" : method === "POST" ? "/duplicate" : ""}`,
    {
      method,
      headers: { "Content-Type": "application/json", ...headers },
      ...(method === "GET"
        ? {}
        : {
            body: JSON.stringify(
              method === "POST"
                ? {}
                : method === "PATCH"
                  ? { expectedRevision: 1, title: "Title" }
                  : { expectedRevision: 1 },
            ),
          }),
    },
  );
}
describe.each(projectMethods)("project %s boundary", (method) => {
  const context = () => ({ params: Promise.resolve({ projectId }) });
  const headers = (response: Response) => {
    for (const [name, value] of Object.entries(PROJECT_HEADERS))
      expect(response.headers.get(name)).toBe(value);
  };
  it.each([true, false])(
    "requires auth and no-store (authenticated=%s)",
    async (authenticated) => {
      if (!authenticated)
        vi.mocked(requireVerifiedUser).mockRejectedValue(
          new AuthenticationRequiredError(),
        );
      const work = vi.fn().mockResolvedValue({
        state: "deleting",
        revision: 2,
        purgeAfter: "2026-10-29T10:00:00Z",
      });
      const response = await projectBoundary(method, work)(
        boundaryRequest(method, { Origin: "https://offline.invalid" }),
        context(),
      );
      expect(response.status).toBe(
        authenticated
          ? method === "DELETE"
            ? 202
            : method === "POST"
              ? 201
              : 200
          : 401,
      );
      headers(response);
      expect(work).toHaveBeenCalledTimes(authenticated ? 1 : 0);
    },
  );
  if (method !== "GET")
    it.each([
      [{}, 400],
      [{ "Sec-Fetch-Site": "same-origin" }, 200],
      [{ Origin: "null", "Sec-Fetch-Site": "same-origin" }, 200],
      [{ Origin: "null" }, 400],
      [
        { Origin: "https://foreign.invalid", "Sec-Fetch-Site": "same-origin" },
        400,
      ],
      [
        { Origin: "https://offline.invalid", "Sec-Fetch-Site": "cross-site" },
        400,
      ],
    ] as const)(
      "enforces mutation Origin/Fetch-Metadata %#",
      async (metadata, status) => {
        const work = boundaryWork();
        const response = await projectBoundary(method, work)(
          boundaryRequest(method, metadata),
          context(),
        );
        expect(response.status).toBe(
          status === 400
            ? 400
            : method === "DELETE"
              ? 202
              : method === "POST"
                ? 201
                : 200,
        );
        headers(response);
        expect(work).toHaveBeenCalledTimes(status === 400 ? 0 : 1);
      },
    );
});
