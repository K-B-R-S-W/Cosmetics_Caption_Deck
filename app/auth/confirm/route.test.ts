import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createServerClient, type CookieMethodsServer } from "@supabase/ssr";
import { GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS } from "./route";
vi.mock("@supabase/ssr", () => ({ createServerClient: vi.fn() }));
vi.mock("@/lib/supabase/config", () => ({
  getPublicSupabaseConfig: () => ({
    url: "https://offline.invalid",
    publishableKey: "publishable-test",
  }),
}));
const token = "pkce_" + "a".repeat(64);
const verify = vi.fn();
let cookieAdapter: CookieMethodsServer;
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(createServerClient).mockImplementation((...args) => {
    cookieAdapter = (args[2] as { cookies: CookieMethodsServer }).cookies;
    return { auth: { verifyOtp: verify } } as unknown as ReturnType<
      typeof createServerClient
    >;
  });
  verify.mockResolvedValue({
    data: { user: { id: "owner" }, session: { access_token: "synthetic" } },
    error: null,
  });
});
function request(
  body: URLSearchParams | string = new URLSearchParams({
    token_hash: token,
    type: "recovery",
  }),
  headers: Record<string, string> = { Origin: "https://app.invalid" },
) {
  return new NextRequest(
    "https://app.invalid/auth/confirm?next=https://evil.invalid&token_hash=ignored-query",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        ...headers,
      },
      body,
    },
  );
}
async function safe(response: Response) {
  expect(response.headers.get("cache-control")).toBe(
    "private, no-store, max-age=0",
  );
  expect(response.headers.get("cdn-cache-control")).toBe("no-store");
  expect(response.headers.get("vercel-cdn-cache-control")).toBe("no-store");
  expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  expect(response.headers.get("location") ?? "").not.toContain(token);
  expect(response.headers.get("location") ?? "").not.toMatch(
    /token_hash|next=|evil/,
  );
  expect(await response.text()).toBe("");
}
describe("POST-only email confirmation", () => {
  it.each(["recovery", "invite"])(
    "verifies %s and redirects without bearer data",
    async (type) => {
      const response = await POST(
        request(
          new URLSearchParams({
            token_hash: token,
            type,
            next: "https://evil.invalid",
          }),
        ),
      );
      expect(response.status).toBe(303);
      expect(response.headers.get("location")).toBe(
        "https://app.invalid/auth/set-password",
      );
      expect(verify).toHaveBeenCalledExactlyOnceWith({
        token_hash: token,
        type,
      });
      await safe(response);
    },
  );
  it.each([
    [{ Origin: "https://app.invalid" }, true],
    [{ Origin: "null", "Sec-Fetch-Site": "same-origin" }, true],
    [{ "Sec-Fetch-Site": "same-origin" }, true],
    [{ Origin: "null" }, false],
    [{}, false],
    [
      { Origin: "https://foreign.invalid", "Sec-Fetch-Site": "same-origin" },
      false,
    ],
    [{ Origin: "null", "Sec-Fetch-Site": "cross-site" }, false],
    [{ Origin: "https://app.invalid", "Sec-Fetch-Site": "cross-site" }, false],
    [{ Origin: "null", "Sec-Fetch-Site": "same-site" }, false],
  ] as const)(
    "enforces Origin and Fetch Metadata %j",
    async (headers, allowed) => {
      const response = await POST(request(undefined, headers));
      expect(verify).toHaveBeenCalledTimes(allowed ? 1 : 0);
      expect(new URL(response.headers.get("location")!).pathname).toBe(
        allowed ? "/auth/set-password" : "/auth/link-error",
      );
      await safe(response);
    },
  );
  it.each([
    "type=recovery",
    "token_hash=" + token,
    "token_hash=" + token + "&type=signup",
    "token_hash=" + token + "&type=recovery&type=invite",
    "token_hash=" + token + "&token_hash=" + token + "&type=recovery",
    "token_hash=" + "a".repeat(201) + "&type=recovery",
    "token_hash=%20" + token + "&type=recovery",
    "token_hash=https%3A%2F%2Fevil.invalid%2Ftoken&type=recovery",
    "token_hash=" + token + "%00&type=invite",
    "token_hash=" + "a".repeat(5000) + "&type=recovery",
  ])(
    "rejects missing/duplicate/invalid/oversized form data before Auth",
    async (body) => {
      const response = await POST(request(body));
      expect(new URL(response.headers.get("location")!).pathname).toBe(
        "/auth/link-error",
      );
      expect(createServerClient).not.toHaveBeenCalled();
      await safe(response);
    },
  );
  it.each(["otp_expired", "invalid_credentials", "otp_already_used"])(
    "safe failure for %s",
    async (code) => {
      verify.mockResolvedValue({
        data: { user: null, session: null },
        error: { code, message: "private" },
      });
      const response = await POST(request());
      expect(response.headers.get("location")).toBe(
        "https://app.invalid/auth/link-error?reason=invalid&purpose=recovery",
      );
      await safe(response);
    },
  );
  it("uses only the network enum for provider outages", async () => {
    verify.mockRejectedValue(new Error("private"));
    const response = await POST(request());
    expect(response.headers.get("location")).toBe(
      "https://app.invalid/auth/link-error?reason=network&purpose=recovery",
    );
    await safe(response);
  });
  it("persists every cookie chunk/removal and SDK header on the final redirect", async () => {
    verify.mockImplementation(async () => {
      await cookieAdapter.setAll!(
        [
          {
            name: "session.0",
            value: "chunk-one",
            options: { path: "/", httpOnly: true, secure: true },
          },
          {
            name: "session.1",
            value: "chunk-two",
            options: { path: "/", sameSite: "lax" },
          },
          {
            name: "stale-session",
            value: "",
            options: { path: "/", maxAge: 0 },
          },
        ],
        { "X-SDK-Test": "kept", "Cache-Control": "public, max-age=999" },
      );
      await cookieAdapter.setAll!(
        [{ name: "session.2", value: "chunk-three", options: { path: "/" } }],
        {},
      );
      return {
        data: { user: { id: "owner" }, session: { access_token: "synthetic" } },
        error: null,
      };
    });
    const response = await POST(request());
    expect(
      response.cookies
        .getAll()
        .map((c) => c.name)
        .sort(),
    ).toEqual(["session.0", "session.1", "session.2", "stale-session"]);
    expect(response.cookies.get("session.0")).toMatchObject({
      value: "chunk-one",
      httpOnly: true,
      secure: true,
    });
    expect(response.cookies.get("stale-session")).toMatchObject({
      value: "",
      maxAge: 0,
    });
    expect(response.headers.get("x-sdk-test")).toBe("kept");
    await safe(response);
  });
  it.each([GET, HEAD])(
    "navigation never consumes tokens and redirects to login",
    async (handler) => {
      const response = await handler(
        new NextRequest(
          "https://app.invalid/auth/confirm?token_hash=" +
            token +
            "&type=recovery",
        ),
      );
      expect(response.headers.get("location")).toBe(
        "https://app.invalid/login",
      );
      expect(verify).not.toHaveBeenCalled();
      await safe(response);
    },
  );
  it.each([PUT, PATCH, DELETE, OPTIONS])(
    "unsupported methods do not invoke Auth",
    async (handler) => {
      const response = await handler();
      expect(response.status).toBe(405);
      expect(verify).not.toHaveBeenCalled();
      await safe(response);
    },
  );
  it("rejects a malformed body/content type without SDK work", async () => {
    const response = await POST(
      request("not a form", {
        Origin: "https://app.invalid",
        "Content-Type": "application/json",
      }),
    );
    expect(createServerClient).not.toHaveBeenCalled();
    await safe(response);
  });
});
