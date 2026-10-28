import { beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@/lib/supabase/server";
import { createServerClient } from "@supabase/ssr";
import {
  isPasswordLinkInput,
  requestPasswordReset,
  updatePassword,
  verifyLink,
} from "./passwordServer";
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@supabase/ssr", () => ({ createServerClient: vi.fn() }));
vi.mock("@/lib/supabase/config", () => ({
  getPublicSupabaseConfig: () => ({
    url: "https://offline.invalid",
    publishableKey: "publishable-test",
  }),
}));
const reset = vi.fn(),
  verify = vi.fn(),
  getUser = vi.fn(),
  update = vi.fn();
const client = {
  auth: {
    resetPasswordForEmail: reset,
    verifyOtp: verify,
    getUser,
    updateUser: update,
  },
};
const token = "pkce_" + "a".repeat(64);
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(createClient).mockResolvedValue(
    client as unknown as Awaited<ReturnType<typeof createClient>>,
  );
  vi.mocked(createServerClient).mockReturnValue(
    client as unknown as ReturnType<typeof createServerClient>,
  );
  getUser.mockResolvedValue({ data: { user: { id: "owner" } }, error: null });
  update.mockResolvedValue({ data: { user: { id: "owner" } }, error: null });
  verify.mockResolvedValue({
    data: { user: { id: "owner" }, session: { access_token: "synthetic" } },
    error: null,
  });
});
describe("publishable-key password helpers", () => {
  it.each([
    null,
    { code: "user_not_found" },
    { code: "over_email_send_rate_limit", status: 429 },
    { code: "user_banned" },
    { status: 503 },
  ])("masks every reset provider outcome %j", async (error) => {
    reset.mockResolvedValue({ data: error ? null : {}, error });
    expect(await requestPasswordReset(" staff@example.invalid ")).toEqual({
      status: "accepted",
      cooldownSeconds: 60,
    });
    expect(reset).toHaveBeenCalledExactlyOnceWith("staff@example.invalid");
    expect(getUser).not.toHaveBeenCalled();
  });
  it("masks reset exceptions and skips invalid input", async () => {
    reset.mockRejectedValue(new Error("private"));
    expect(await requestPasswordReset("staff@example.invalid")).toEqual({
      status: "accepted",
      cooldownSeconds: 60,
    });
    vi.clearAllMocks();
    expect(await requestPasswordReset("bad")).toMatchObject({
      status: "validation-error",
    });
    expect(createClient).not.toHaveBeenCalled();
  });
  it.each([token, "b".repeat(40), "c".repeat(128), "X_-".repeat(10)])(
    "accepts bounded transport shapes; Auth remains authoritative",
    async (tokenHash) => {
      expect(await verifyLink({ tokenHash, type: "recovery" })).toEqual({
        status: "verified",
      });
      expect(verify).toHaveBeenCalledExactlyOnceWith({
        token_hash: tokenHash,
        type: "recovery",
      });
    },
  );
  it.each([
    undefined,
    [],
    "a".repeat(19),
    "a".repeat(201),
    "a".repeat(20) + " ",
    "https://example.invalid/token",
    "a".repeat(25) + "\n",
    "a".repeat(25) + "\0",
  ])(
    "rejects unsafe hash input %j before creating a client",
    async (tokenHash) => {
      expect(isPasswordLinkInput({ tokenHash, type: "invite" })).toBe(false);
      expect(await verifyLink({ tokenHash, type: "invite" })).toEqual({
        status: "invalid",
      });
      expect(createClient).not.toHaveBeenCalled();
    },
  );
  it.each(["signup", "email", "magiclink", [], null])(
    "rejects unsupported runtime type %j",
    async (type) => {
      expect(await verifyLink({ tokenHash: token, type })).toEqual({
        status: "invalid",
      });
      expect(verify).not.toHaveBeenCalled();
    },
  );
  it("uses a route-supplied cookie adapter and the publishable key", async () => {
    const cookies = { getAll: () => [], setAll: vi.fn() };
    expect(
      await verifyLink({ tokenHash: token, type: "invite" }, cookies),
    ).toEqual({ status: "verified" });
    expect(createServerClient).toHaveBeenCalledExactlyOnceWith(
      "https://offline.invalid",
      "publishable-test",
      { cookies },
    );
    expect(createClient).not.toHaveBeenCalled();
  });
  it.each([
    { user: null, session: { access_token: "synthetic" } },
    { user: { id: "owner" }, session: null },
    { user: { id: "owner" }, session: {} },
  ])("requires both verified user and session %j", async (data) => {
    verify.mockResolvedValue({ data, error: null });
    expect(await verifyLink({ tokenHash: token, type: "invite" })).toEqual({
      status: "invalid",
    });
  });
  it.each(["otp_expired", "otp_disabled", "validation_failed"])(
    "maps invalid/used links to a safe denial: %s",
    async (code) => {
      verify.mockResolvedValue({
        data: {},
        error: { code, message: "private" },
      });
      expect(await verifyLink({ tokenHash: token, type: "recovery" })).toEqual({
        status: "invalid",
      });
    },
  );
  it("maps link outages without raw errors", async () => {
    verify.mockRejectedValue(new Error("private"));
    expect(await verifyLink({ tokenHash: token, type: "recovery" })).toEqual({
      status: "network",
    });
  });
  it("re-verifies before changing a password and fixes the destination", async () => {
    expect(await updatePassword("  long passphrase  ")).toEqual({
      status: "success",
      redirectTo: "/projects",
    });
    expect(getUser).toHaveBeenCalledTimes(1);
    expect(getUser.mock.invocationCallOrder[0]).toBeLessThan(
      update.mock.invocationCallOrder[0],
    );
    expect(update).toHaveBeenCalledExactlyOnceWith({
      password: "  long passphrase  ",
    });
  });
  it.each([
    { data: { user: null }, error: null },
    { data: { user: null }, error: { code: "bad_jwt" } },
  ])("blocks updates without a verified user", async (result) => {
    getUser.mockResolvedValue(result);
    expect(await updatePassword("long passphrase")).toEqual({
      status: "expired",
    });
    expect(update).not.toHaveBeenCalled();
  });
  it.each([
    ["weak_password", "weak-password"],
    ["same_password", "same-password"],
    ["session_expired", "expired"],
    ["reauthentication_needed", "expired"],
    ["unexpected_code", "failure"],
  ])("maps structured password error %s", async (code, status) => {
    update.mockResolvedValue({ data: {}, error: { code, message: "private" } });
    expect(await updatePassword("long passphrase")).toEqual({ status });
  });
  it("rejects short passwords before invoking Auth", async () => {
    expect(await updatePassword("short")).toMatchObject({
      status: "validation-error",
    });
    expect(createClient).not.toHaveBeenCalled();
  });
  it("handles getUser outages without mutating and missing update users as failures", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { status: 503 } });
    expect(await updatePassword("long passphrase")).toEqual({
      status: "failure",
    });
    expect(update).not.toHaveBeenCalled();
    getUser.mockResolvedValue({ data: { user: { id: "owner" } }, error: null });
    update.mockResolvedValue({ data: { user: null }, error: null });
    expect(await updatePassword("long passphrase")).toEqual({
      status: "failure",
    });
  });
});
