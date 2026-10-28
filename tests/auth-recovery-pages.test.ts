import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  requireVerifiedUser,
  AuthenticationRequiredError,
} from "@/lib/auth/session";
import { verifyLink } from "@/lib/auth/passwordServer";
import ContinuePage from "@/app/auth/continue/page";
import SetPasswordPage from "@/app/auth/set-password/page";
import LinkErrorPage from "@/app/auth/link-error/page";
import LoginPage from "@/app/login/page";
import ForgotPasswordPage from "@/app/forgot-password/page";
import { LINK_ERROR_COPY } from "@/lib/auth/authPageCopy";
vi.mock("@/lib/auth/session", async (original) => ({
  ...(await original<typeof import("@/lib/auth/session")>()),
  requireVerifiedUser: vi.fn(),
}));
vi.mock("@/lib/auth/passwordServer", async (original) => ({
  ...(await original<typeof import("@/lib/auth/passwordServer")>()),
  verifyLink: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`REDIRECT:${path}`);
  },
}));
vi.mock("@/components/auth/ContinueButton", () => ({
  ContinueButton: () => createElement("button", { type: "submit" }, "Continue"),
}));
vi.mock("@/components/auth/SetPasswordForm", () => ({
  SetPasswordForm: () => createElement("div", null, "password-form"),
}));
vi.mock("@/components/auth/ForgotPasswordForm", () => ({
  ForgotPasswordForm: () => createElement("div", null, "request-form"),
}));
vi.mock("@/components/auth/LoginForm", () => ({
  LoginForm: () => createElement("div", null, "login-form"),
}));
const token = "rec_valid_0123456789abcdef";
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireVerifiedUser).mockResolvedValue({
    id: "owner",
    email: "staff@captiondeck.test",
  } as Awaited<ReturnType<typeof requireVerifiedUser>>);
});
describe("recovery server pages", () => {
  it.each(["recovery", "invite"])(
    "renders %s hidden fields without any Auth call or token-bearing client props",
    async (type) => {
      const element = await ContinuePage({
        searchParams: Promise.resolve({ token_hash: token, type }),
      });
      const html = renderToStaticMarkup(element);
      expect(html).toContain('method="post"');
      expect(html).toContain('action="/auth/confirm"');
      expect(html).toContain(`name="token_hash" value="${token}"`);
      expect(html).toContain(`name="type" value="${type}"`);
      expect(html).not.toContain('name="next"');
      expect(html).toContain(
        '<a href="/login" class="cd-btn cd-btn-ghost cd-btn-md"',
      );
      expect(verifyLink).not.toHaveBeenCalled();
      expect(requireVerifiedUser).not.toHaveBeenCalled();
      const form = element.props.children;
      const button = form.props.children[2];
      expect(button.props).toEqual({});
    },
  );
  it.each([
    {},
    { type: "recovery" },
    { token_hash: token },
    { token_hash: [token], type: "invite" },
    { token_hash: token, type: ["recovery"] },
    { token_hash: token, type: "signup" },
    { token_hash: "invalid", type: "recovery" },
  ])("redirects bad input with only safe enums %j", async (params) => {
    await expect(
      ContinuePage({ searchParams: Promise.resolve(params) }),
    ).rejects.toThrow(
      /^REDIRECT:\/auth\/link-error\?reason=invalid(?:&purpose=(?:recovery|invite))?$/,
    );
    expect(verifyLink).not.toHaveBeenCalled();
  });
  it("requires a verified session on set-password using the existing guard/fallback", async () => {
    vi.mocked(requireVerifiedUser).mockRejectedValue(
      new AuthenticationRequiredError(),
    );
    await expect(SetPasswordPage()).rejects.toThrow(
      /^REDIRECT:\/login\?next=%2Fprojects$/,
    );
  });
  it("shows verified account email with neutral heading", async () => {
    const html = renderToStaticMarkup(await SetPasswordPage());
    expect(html).toContain("Account: staff@captiondeck.test");
    expect(html).toContain("Set your password");
    expect(html).not.toContain("Set a new password");
  });
  it("keeps Forgot password navigation a small ghost link", async () => {
    vi.mocked(requireVerifiedUser).mockRejectedValue(
      new AuthenticationRequiredError(),
    );
    const html = renderToStaticMarkup(
      await LoginPage({ searchParams: Promise.resolve({}) }),
    );
    expect(html).toContain(
      '<a href="/forgot-password" class="cd-btn cd-btn-ghost cd-btn-sm">Forgot password?</a>',
    );
  });
  it("keeps forgot-password public even when a session exists", () => {
    const html = renderToStaticMarkup(ForgotPasswordPage());
    expect(html).toContain("request-form");
    expect(requireVerifiedUser).not.toHaveBeenCalled();
  });
  it.each([
    {},
    { reason: "invalid", purpose: "recovery" },
    { reason: "bad<script>", purpose: "invite" },
    { reason: "network", purpose: "unexpected" },
    { reason: ["network"], purpose: "invite" },
  ])("does not echo untrusted link errors %j", async (params) => {
    const html = renderToStaticMarkup(
      await LinkErrorPage({ searchParams: Promise.resolve(params) }),
    );
    expect(html).toContain(LINK_ERROR_COPY.invalid);
    expect(html).toContain(
      '<a href="/forgot-password" class="cd-btn cd-btn-primary cd-btn-md"',
    );
    expect(html).toContain(
      '<a href="/login" class="cd-btn cd-btn-ghost cd-btn-md"',
    );
    expect(html).not.toContain("unexpected");
    expect(html).not.toContain("&lt;script&gt;");
    expect(html).not.toContain(LINK_ERROR_COPY.invite);
  });
  it("offers administrator resend for invite and no retry action", async () => {
    const html = renderToStaticMarkup(
      await LinkErrorPage({
        searchParams: Promise.resolve({ reason: "invalid", purpose: "invite" }),
      }),
    );
    expect(html).toContain(LINK_ERROR_COPY.invite);
    expect(html).not.toContain('href="/forgot-password"');
    expect(html).not.toContain("<button");
  });
  it("network variant offers reset and login even for invite", async () => {
    const html = renderToStaticMarkup(
      await LinkErrorPage({
        searchParams: Promise.resolve({ reason: "network", purpose: "invite" }),
      }),
    );
    expect(html).toContain(LINK_ERROR_COPY.network);
    expect(html).toContain(
      '<a href="/forgot-password" class="cd-btn cd-btn-primary cd-btn-md"',
    );
    expect(html).toContain(
      '<a href="/login" class="cd-btn cd-btn-ghost cd-btn-md"',
    );
    expect(html).toContain('href="/login"');
    expect(html).not.toContain("<button");
  });
});
