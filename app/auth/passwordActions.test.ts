import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  requestPasswordResetAction,
  updatePasswordAction,
} from "./passwordActions";
import {
  requestPasswordReset,
  updatePassword,
} from "@/lib/auth/passwordServer";
vi.mock("@/lib/auth/passwordServer", () => ({
  requestPasswordReset: vi.fn(),
  updatePassword: vi.fn(),
}));
beforeEach(() => vi.clearAllMocks());
describe("password server actions", () => {
  it("blocks malformed reset input before invoking the helper", async () => {
    expect(await requestPasswordResetAction(null)).toMatchObject({
      status: "validation-error",
    });
    expect(requestPasswordReset).not.toHaveBeenCalled();
  });
  it("delegates a valid reset and returns accepted without account diagnostics", async () => {
    vi.mocked(requestPasswordReset).mockResolvedValue({
      status: "accepted",
      cooldownSeconds: 60,
    });
    expect(await requestPasswordResetAction("staff@example.invalid")).toEqual({
      status: "accepted",
      cooldownSeconds: 60,
    });
    expect(requestPasswordReset).toHaveBeenCalledExactlyOnceWith(
      "staff@example.invalid",
    );
  });
  it("masks thrown reset-helper errors", async () => {
    vi.mocked(requestPasswordReset).mockRejectedValue(new Error("private"));
    expect(await requestPasswordResetAction("staff@example.invalid")).toEqual({
      status: "accepted",
      cooldownSeconds: 60,
    });
  });
  it.each([
    null,
    {},
    { newPassword: "short", confirmation: "short" },
    { newPassword: "long passphrase", confirmation: "different" },
  ])("validates password and confirmation before mutation", async (input) => {
    expect(await updatePasswordAction(input)).toMatchObject({
      status: "validation-error",
    });
    expect(updatePassword).not.toHaveBeenCalled();
  });
  it("ignores supplied destinations/identifiers and forwards only the password", async () => {
    vi.mocked(updatePassword).mockResolvedValue({
      status: "success",
      redirectTo: "/projects",
    });
    expect(
      await updatePasswordAction({
        newPassword: "long passphrase",
        confirmation: "long passphrase",
        next: "https://evil.invalid",
        userId: "foreign",
      }),
    ).toEqual({ status: "success", redirectTo: "/projects" });
    expect(updatePassword).toHaveBeenCalledExactlyOnceWith("long passphrase");
  });
  it("returns only a generic failure for thrown mutation errors", async () => {
    vi.mocked(updatePassword).mockRejectedValue(new Error("private"));
    expect(
      await updatePasswordAction({
        newPassword: "long passphrase",
        confirmation: "long passphrase",
      }),
    ).toEqual({ status: "failure" });
  });
});
