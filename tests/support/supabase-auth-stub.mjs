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

export function startSupabaseAuthStub() {
  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", AUTH_STUB_URL);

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
