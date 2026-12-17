import http from "node:http";

export const AUTH_STUB_HOST = "127.0.0.1";
export const AUTH_STUB_PORT = 54329;
export const AUTH_STUB_URL = `http://${AUTH_STUB_HOST}:${AUTH_STUB_PORT}`;
export const AUTH_STUB_PUBLISHABLE_KEY = "captiondeck-test-publishable-key";
export const AUTH_STUB_EMAIL = "staff@captiondeck.test";
export const AUTH_STUB_PASSWORD = "TestPassword123!";

const USER_ID = "00000000-0000-4000-8000-000000000001";

function base64Url(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function accessToken() {
  const now = Math.floor(Date.now() / 1000);
  return [
    base64Url({ alg: "HS256", typ: "JWT" }),
    base64Url({
      aud: "authenticated",
      exp: now + 3600,
      iat: now,
      iss: `${AUTH_STUB_URL}/auth/v1`,
      role: "authenticated",
      session_id: "00000000-0000-4000-8000-000000000002",
      sub: USER_ID,
      email: AUTH_STUB_EMAIL,
    }),
    "test-signature",
  ].join(".");
}

function user() {
  return {
    id: USER_ID,
    aud: "authenticated",
    role: "authenticated",
    email: AUTH_STUB_EMAIL,
    email_confirmed_at: "2026-10-15T00:00:00.000Z",
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: {},
    identities: [],
    created_at: "2026-10-15T00:00:00.000Z",
    updated_at: "2026-10-15T00:00:00.000Z",
  };
}

function sendJson(response, status, body) {
  response.writeHead(status, {
    "content-type": "application/json",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify(body));
}

async function readJson(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

function session() {
  return {
    access_token: accessToken(),
    refresh_token: "captiondeck-test-refresh-token",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: user(),
  };
}

export function startSupabaseAuthStub() {
  let verifyCount = 0;
  const projectOwner = USER_ID;
  const seedProjects = (count = 2) =>
    Array.from({ length: count }, (_, i) => ({
      id: `11111111-1111-4111-8111-${String(i + 1).padStart(12, "0")}`,
      owner_id: projectOwner,
      title:
        i === 0
          ? "A long English project title for the weekly media production campaign and review"
          : i === 1
            ? "\u0dc3\u0dd2\u0d82\u0dc4\u0dbd ".repeat(12).trim()
            : `Project ${i + 1}`,
      updated_at: new Date(
        Date.UTC(2026, 9, 27, 12, 0, 0) - i * 1000,
      ).toISOString(),
      version: 1,
      status: "draft",
      source_metadata: {},
    }));
  let projects = seedProjects();
  let projectMode = "populated";
  let projectSequence = 100;
  // Isolated persistence fixtures. Existing handlers below remain unchanged.
  const persistenceDocuments = new Map();
  let persistenceMode = "empty", persistenceWrites = 0;
  const persistenceCanonical = value => {
    if (Array.isArray(value)) return `[${value.map(persistenceCanonical).join(",")}]`;
    if (value && typeof value === "object") return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${persistenceCanonical(value[key])}`).join(",")}}`;
    return JSON.stringify(value);
  };

  let sourceSignOutFails = false;
  const deletionReceipts = new Map();
  let deletionMode = "success", deletionCalls = 0;
  const markDeleted = id => {
    const row = projects.find(row => row.id === id && row.owner_id === projectOwner);
    if (!row) return deletionReceipts.get(id);
    const receipt = { state: "deleting", revision: row.version + 1, purge_after: "2026-10-29T15:05:00.000Z" };
    deletionReceipts.set(id, receipt);
    projects = projects.filter(row => row.id !== id); persistenceDocuments.delete(id);
    return receipt;
  };
  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", AUTH_STUB_URL);
    // Stage 5F mocked owner-only RPCs. No production imports or live services.
    if (request.method === "POST" && /^\/__test\/(projects|persistence|source-reconnect|duplicate)$/.test(url.pathname)) {
      deletionReceipts.clear(); deletionMode = "success"; deletionCalls = 0;
    }
    if (url.pathname === "/__test/deletion") {
      if (request.method === "POST") {
        const body = await readJson(request); deletionMode = body.mode ?? "success";
        if (body.deleteElsewhere) markDeleted(body.projectId);
      }
      return sendJson(response, 200, { calls: deletionCalls, receipts: [...deletionReceipts.keys()] });
    }
    if (request.method === "POST" && ["/rest/v1/rpc/delete_owned_project", "/rest/v1/rpc/project_deletion_status"].includes(url.pathname)) {
      const body = await readJson(request);
      const fail = message => sendJson(response,400,{message,code:"P0001"});
      if (!(request.headers.authorization ?? "").startsWith("Bearer ey")) return fail("PROJECT_NOT_FOUND");
      if (url.pathname.endsWith("project_deletion_status")) {
        const receipt = deletionReceipts.get(body.p_project_id);
        return receipt ? sendJson(response,200,[receipt]) : fail("PROJECT_NOT_FOUND");
      }
      deletionCalls++;
      const row = projects.find(row => row.id === body.p_project_id && row.owner_id === projectOwner);
      const existing = deletionReceipts.get(body.p_project_id);
      if (existing) return sendJson(response,200,[{...existing,state:"deleted"}]);
      if (!row || deletionMode === "not-found") return fail("PROJECT_NOT_FOUND");
      if (deletionMode === "conflict" || row.version !== body.p_expected_revision) return fail("PROJECT_REVISION_CONFLICT");
      if (deletionMode === "unavailable") return sendJson(response,503,{message:"stub unavailable"});
      if (deletionMode === "drift") return fail("PROJECT_DELETE_OWNER_DRIFT");
      return sendJson(response,200,[markDeleted(body.p_project_id)]);
    }

    // Browser-only CORS for the new local reconnect reauthorization lookup.
    if(url.pathname === "/auth/v1/user" && ["http://localhost:3000","http://127.0.0.1:3100"].includes(request.headers.origin)) {
      response.setHeader("Access-Control-Allow-Origin",request.headers.origin);
      response.setHeader("Access-Control-Allow-Headers","authorization,apikey,x-client-info,x-supabase-api-version");
      response.setHeader("Access-Control-Allow-Methods","GET,OPTIONS");
      if(request.method === "OPTIONS"){response.writeHead(204);response.end();return;}
    }

    // Stage 5E-only local fixtures and v2 RPC. Existing handlers remain below.
    if(url.pathname === "/__test/source-sign-out" && request.method === "POST") {
      sourceSignOutFails=Boolean((await readJson(request)).fail);return sendJson(response,200,{ok:true});
    }
    if(url.pathname === "/auth/v1/logout" && sourceSignOutFails) return sendJson(response,500,{code:500,error_code:"unexpected_failure",msg:"stub sign-out failure"});
    if (url.pathname === "/__test/source-reconnect" && request.method === "POST") {
      const body = await readJson(request);
      sourceSignOutFails=false;
      projects = seedProjects(1); projectMode = "populated"; persistenceMode = body.mode ?? "current";
      persistenceWrites = 0; persistenceDocuments.clear();
      const row = projects[0];row.title = "Reconnect project";row.source_metadata=body.summary??{};row.source_fingerprint=body.identity??null;
      persistenceDocuments.set(row.id,{caption_document:body.document,document_schema_version:17});
      return sendJson(response,200,{ok:true});
    }
    if (url.pathname === "/rest/v1/rpc/save_owned_project_v2" && request.method === "POST") {
      const body = await readJson(request);
      const row = projects.find(row => row.id === body.p_project_id && row.owner_id === projectOwner);
      const fail = message => sendJson(response, 400, { message, code: "P0001" });
      if (!(request.headers.authorization ?? "").startsWith("Bearer ey") || !row) return fail("PROJECT_NOT_FOUND");
      persistenceWrites++;
      if (persistenceMode === "backend-failure") return sendJson(response, 503, { message: "stub unavailable" });
      if (row.version !== body.p_expected_revision) return fail("PROJECT_REVISION_CONFLICT");
      const stored = persistenceDocuments.get(row.id) ?? { caption_document: {}, document_schema_version: null };
      const identityChanged = persistenceCanonical(row.source_fingerprint ?? null) !== persistenceCanonical(body.p_source_fingerprint ?? null);
      const changed = identityChanged || persistenceCanonical(stored.caption_document) !== persistenceCanonical(body.p_document) || stored.document_schema_version !== body.p_document_schema_version || row.title !== body.p_title || persistenceCanonical(row.source_metadata) !== persistenceCanonical(body.p_source_metadata);
      if (changed && row.version === 2147483647) return fail("PROJECT_REVISION_OVERFLOW");
      if (changed) {
        persistenceDocuments.set(row.id, { caption_document: body.p_document, document_schema_version: body.p_document_schema_version });
        row.source_fingerprint = body.p_source_fingerprint ?? null;
        row.title = body.p_title; row.source_metadata = body.p_source_metadata; row.version++;
        row.updated_at = new Date(Date.UTC(2026, 9, 28, 12, 0, row.version)).toISOString();
      }
      return sendJson(response, 200, [{ revision: row.version, updated_at: row.updated_at, changed }]);
    }
    if (url.pathname === "/__test/persistence" && request.method === "POST") {
      const body = await readJson(request);
      projects = seedProjects(1); projectMode = "populated";
      persistenceDocuments.clear(); persistenceWrites = 0; persistenceMode = body.mode ?? "empty";
      const row = projects[0]; row.title = "Persistence project";
      if (persistenceMode === "overflow") row.version = 2147483647;
      persistenceDocuments.set(row.id, { caption_document: body.document ?? {}, document_schema_version: body.documentSchemaVersion ?? null });
      return sendJson(response, 200, { ok: true });
    }
    if (url.pathname === "/__test/persistence" && request.method === "GET")
      return sendJson(response, 200, { writes: persistenceWrites });
    if (url.pathname === "/__test/projects" && request.method === "POST") {
      persistenceDocuments.clear(); persistenceWrites = 0; persistenceMode = "empty";
    }
    if (url.pathname === "/rest/v1/projects" && request.method === "GET" && (url.searchParams.get("select") ?? "").split(",").includes("caption_document")) {
      if (!(request.headers.authorization ?? "").startsWith("Bearer ey")) return sendJson(response, 401, { message: "denied" });
      if (projectMode === "error" || persistenceMode === "backend-failure") return sendJson(response, 503, { message: "stub unavailable" });
      const rows = projects.filter(row => url.searchParams.get("owner_id") === `eq.${projectOwner}` && url.searchParams.get("id") === `eq.${row.id}`);
      return sendJson(response, 200, rows.map(row => {
        const stored = { ...row, ...(persistenceDocuments.get(row.id) ?? { caption_document: {}, document_schema_version: null }) };
        return Object.fromEntries(url.searchParams.get("select").split(",").map(key => [key, stored[key]]));
      }));
    }
    if (url.pathname === "/rest/v1/rpc/save_owned_project" && request.method === "POST") {
      const body = await readJson(request);
      const row = projects.find(row => row.id === body.p_project_id && row.owner_id === projectOwner);
      const fail = message => sendJson(response, 400, { message, code: "P0001" });
      if (!(request.headers.authorization ?? "").startsWith("Bearer ey") || !row) return fail("PROJECT_NOT_FOUND");
      persistenceWrites++;
      if (persistenceMode === "backend-failure") return sendJson(response, 503, { message: "stub unavailable" });
      if (row.version !== body.p_expected_revision) return fail("PROJECT_REVISION_CONFLICT");
      const stored = persistenceDocuments.get(row.id) ?? { caption_document: {}, document_schema_version: null };
      const changed = persistenceCanonical(stored.caption_document) !== persistenceCanonical(body.p_document) || stored.document_schema_version !== body.p_document_schema_version || row.title !== body.p_title || persistenceCanonical(row.source_metadata) !== persistenceCanonical(body.p_source_metadata);
      if (changed && row.version === 2147483647) return fail("PROJECT_REVISION_OVERFLOW");
      if (changed) {
        persistenceDocuments.set(row.id, { caption_document: body.p_document, document_schema_version: body.p_document_schema_version });
        row.title = body.p_title; row.source_metadata = body.p_source_metadata; row.version++;
        row.updated_at = new Date(Date.UTC(2026, 9, 28, 12, 0, row.version)).toISOString();
      }
      return sendJson(response, 200, [{ revision: row.version, updated_at: row.updated_at, changed }]);
    }

    // Duplicate-only fixture extension; every pre-existing handler is preserved below.
    if (url.pathname === "/__test/duplicate" && request.method === "POST") {
      const body = await readJson(request);
      projectMode = body.mode ?? "duplicate-populated";
      projects = seedProjects(projectMode === "duplicate-cap" ? 100 : 2);
      persistenceDocuments.clear(); persistenceMode = "empty";
      if (projectMode === "duplicate-unsupported") persistenceDocuments.set(projects[0].id, { caption_document: { version: 18 }, document_schema_version: 18 });
      if (projectMode === "duplicate-long") projects[0].title = "A".repeat(112) + " " + "B".repeat(7);
      return sendJson(response, 200, { ok: true });
    }
    if (url.pathname === "/rest/v1/rpc/duplicate_owned_project" && request.method === "POST") {
      const body = await readJson(request);
      const fail = message => sendJson(response, 400, { message, code: "P0001" });
      const source = projects.find(row => row.id === body.p_project_id && row.owner_id === projectOwner);
      if (!(request.headers.authorization ?? "").startsWith("Bearer ey") || !source || projectMode === "duplicate-not-found") return fail("PROJECT_NOT_FOUND");
      if (projects.filter(row => row.owner_id === projectOwner).length >= 100) return fail("PROJECT_LIMIT_REACHED");
      if (projectMode === "duplicate-unavailable") return sendJson(response, 503, { message: "private stub diagnostic" });
      const stored = persistenceDocuments.get(source.id) ?? { caption_document: {}, document_schema_version: null };
      const sentinel = stored.document_schema_version === null && persistenceCanonical(stored.caption_document) === "{}";
      const current = stored.document_schema_version === 17 && stored.caption_document?.version === 17 && Buffer.byteLength(JSON.stringify(stored.caption_document), "utf8") <= 2097152;
      if (!(sentinel || current)) return fail("PROJECT_UNSUPPORTED");
      const chars = [...source.title];
      const prefix = chars.length <= 113 ? source.title : chars.slice(0,113).join("").trimEnd();
      const row = { ...seedProjects(1)[0], id: `11111111-1111-4111-8111-${String(++projectSequence).padStart(12,"0")}`, title: prefix + " (copy)", version: 1, status: "draft", source_metadata: structuredClone(source.source_metadata), source_fingerprint: null, updated_at: "2026-10-28T13:00:00.000Z" };
      projects.unshift(row);
      persistenceDocuments.set(row.id, structuredClone(stored));
      return sendJson(response, 200, [row]);
    }

    // Isolated project fixtures for server-side DAL calls. No production imports.
    if (request.method === "POST" && url.pathname === "/__test/projects") {
      const body = await readJson(request);
      projectMode = body.mode ?? "populated";
      projects = seedProjects(
        projectMode === "empty" ? 0 : projectMode === "paged" ? 25 : 2,
      );
      return sendJson(response, 200, { ok: true });
    }
    if (url.pathname === "/rest/v1/projects" && request.method === "GET") {
      if (!(request.headers.authorization ?? "").startsWith("Bearer ey"))
        return sendJson(response, 401, { message: "denied" });
      if (projectMode === "error")
        return sendJson(response, 503, { message: "stub unavailable" });
      const owner = url.searchParams.get("owner_id"),
        id = url.searchParams.get("id");
      if (owner !== `eq.${projectOwner}`) return sendJson(response, 200, []);
      let rows = projects.filter((p) => !id || id === `eq.${p.id}`);
      const order = url.searchParams.get("order");
      if (order && order !== "updated_at.desc,id.asc")
        return sendJson(response, 400, { message: "unsupported order" });
      rows = [...rows].sort(
        (a, b) =>
          b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id),
      );
      const cursor = url.searchParams.get("or");
      if (cursor) {
        const match =
          /^\(updated_at\.lt\.(.+),and\(updated_at\.eq\.(.+),id\.gt\.([0-9a-f-]+)\)\)$/.exec(
            cursor,
          );
        if (!match || match[1] !== match[2])
          return sendJson(response, 400, { message: "invalid cursor" });
        rows = rows.filter(
          (p) =>
            p.updated_at < match[1] ||
            (p.updated_at === match[1] && p.id > match[3]),
        );
      }
      const limit = Number(url.searchParams.get("limit") ?? 1);
      const columns = (url.searchParams.get("select") ?? "id").split(",");
      return sendJson(
        response,
        200,
        rows
          .slice(0, limit)
          .map((p) => Object.fromEntries(columns.map((k) => k.startsWith("first_cue_id:")
            // Projects page activity: every other fixture project has captions.
            ? ["first_cue_id", Number(p.id.slice(-2)) % 2 ? "stub-cue" : null]
            : [k, p[k]]))),
      );
    }
    if (url.pathname === "/rest/v1/transcription_jobs" && request.method === "GET") {
      if (!(request.headers.authorization ?? "").startsWith("Bearer ey"))
        return sendJson(response, 401, { message: "denied" });
      // Editor fixtures start without a transcription job. Tests needing jobs
      // intercept the app's latest-job endpoint instead of seeding this table.
      return sendJson(response, 200, []);
    }
    if (
      request.method === "POST" &&
      [
        "/rest/v1/rpc/create_owned_project",
        "/rest/v1/rpc/rename_owned_project",
      ].includes(url.pathname)
    ) {
      if (!(request.headers.authorization ?? "").startsWith("Bearer ey"))
        return sendJson(response, 401, { message: "PROJECT_NOT_FOUND" });
      const body = await readJson(request);
      if (projectMode === "error")
        return sendJson(response, 503, { message: "stub unavailable" });
      if (url.pathname.endsWith("create_owned_project")) {
        if (projectMode === "limit" || projects.length >= 100)
          return sendJson(response, 400, {
            message: "PROJECT_LIMIT_REACHED",
            code: "P0001",
          });
        const row = {
          ...seedProjects(1)[0],
          id: `11111111-1111-4111-8111-${String(++projectSequence).padStart(12, "0")}`,
          title: body.p_title,
        };
        projects.unshift(row);
        return sendJson(response, 200, [row]);
      }
      const row = projects.find(
        (p) => p.id === body.p_project_id && p.owner_id === projectOwner,
      );
      if (!row)
        return sendJson(response, 400, {
          message: "PROJECT_NOT_FOUND",
          code: "P0001",
        });
      if (
        projectMode === "conflict" ||
        row.version !== body.p_expected_revision
      )
        return sendJson(response, 400, {
          message: "PROJECT_REVISION_CONFLICT",
          code: "P0001",
        });
      if (row.title !== body.p_title) {
        row.title = body.p_title;
        row.version++;
        row.updated_at = "2026-10-28T12:00:00.000Z";
      }
      return sendJson(response, 200, [row]);
    }

    // Synthetic counters and Auth outcomes only. This module is not imported
    // by production; callers start it solely through existing mock runners.
    if (request.method === "GET" && url.pathname === "/__test/verify-count") {
      const count = verifyCount;
      if (url.searchParams.get("reset") === "1") verifyCount = 0;
      return sendJson(response, 200, {
        count: url.searchParams.get("reset") === "1" ? 0 : count,
      });
    }
    if (request.method === "POST" && url.pathname === "/auth/v1/recover") {
      const body = await readJson(request);
      if (body.email === "rate-limited@captiondeck.test")
        return sendJson(response, 429, {
          code: 429,
          error_code: "over_email_send_rate_limit",
          msg: "stub rate limit",
        });
      if (body.email === "network-error@captiondeck.test")
        return sendJson(response, 503, {
          code: 503,
          error_code: "unexpected_failure",
          msg: "stub unavailable",
        });
      return sendJson(response, 200, {});
    }
    if (request.method === "POST" && url.pathname === "/auth/v1/verify") {
      verifyCount += 1;
      const body = await readJson(request);
      const valid =
        (body.type === "recovery" &&
          body.token_hash === "rec_valid_0123456789abcdef") ||
        (body.type === "invite" &&
          body.token_hash === "inv_valid_0123456789abcdef");
      if (body.token_hash === "rec_network_0123456789abcdef")
        return sendJson(response, 503, {
          code: 503,
          error_code: "unexpected_failure",
          msg: "stub unavailable",
        });
      if (!valid)
        return sendJson(response, 403, {
          code: 403,
          error_code: "otp_expired",
          msg: "stub expired, used or invalid link",
        });
      return sendJson(response, 200, session());
    }
    if (request.method === "PUT" && url.pathname === "/auth/v1/user") {
      if (!(request.headers.authorization ?? "").startsWith("Bearer ey"))
        return sendJson(response, 401, {
          code: 401,
          error_code: "bad_jwt",
          msg: "stub missing token",
        });
      const body = await readJson(request);
      if (body.password === "WeakPassword123!")
        return sendJson(response, 422, {
          code: 422,
          error_code: "weak_password",
          msg: "stub weak password",
        });
      if (body.password === "SamePassword123!")
        return sendJson(response, 422, {
          code: 422,
          error_code: "same_password",
          msg: "stub same password",
        });
      return sendJson(response, 200, user());
    }

    if (request.method === "POST" && url.pathname === "/auth/v1/token") {
      const body = await readJson(request);
      if (body.email === "rate-limited@captiondeck.test") {
        return sendJson(response, 429, {
          code: "over_request_rate_limit",
          message: "stub rate limit",
        });
      }
      if (body.email === "network-error@captiondeck.test") {
        return sendJson(response, 503, {
          code: "unexpected_failure",
          message: "stub unavailable",
        });
      }
      if (
        body.email !== AUTH_STUB_EMAIL ||
        body.password !== AUTH_STUB_PASSWORD
      ) {
        return sendJson(response, 400, {
          code: "invalid_credentials",
          message: "stub invalid credentials",
        });
      }

      return sendJson(response, 200, {
        access_token: accessToken(),
        refresh_token: "captiondeck-test-refresh-token",
        token_type: "bearer",
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: user(),
      });
    }

    if (request.method === "GET" && url.pathname === "/auth/v1/user") {
      const authorization = request.headers.authorization ?? "";
      if (!authorization.startsWith("Bearer ey")) {
        return sendJson(response, 401, {
          code: "bad_jwt",
          message: "stub missing token",
        });
      }
      return sendJson(response, 200, user());
    }

    if (request.method === "POST" && url.pathname === "/auth/v1/logout") {
      response.writeHead(204, { "cache-control": "no-store" });
      return response.end();
    }

    if (request.method === "POST" && url.pathname === "/auth/v1/signup") {
      return sendJson(response, 422, {
        code: "signup_disabled",
        message: "stub signup disabled",
      });
    }

    return sendJson(response, 404, {
      code: "stub_not_found",
      message: "stub route not found",
    });
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(AUTH_STUB_PORT, AUTH_STUB_HOST, () => resolve(server));
  });
}
