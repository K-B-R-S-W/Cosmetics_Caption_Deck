import { describe, expect, it } from "vitest";
import {
  acceptedResetRequest,
  resetCooldownRemaining,
  RESET_PASSWORD_COPY,
  SET_PASSWORD_COPY,
  validateNewPassword,
  validatePasswordConfirmation,
  validateResetEmail,
} from "./passwordState";
import { validateLoginCredentials } from "./loginState";
describe("password form state", () => {
  it.each([undefined, null, "", "  ", [], {}])(
    "rejects a missing email %j",
    (email) => {
      expect(validateResetEmail(email)).toEqual({
        email: RESET_PASSWORD_COPY.emailRequired,
      });
    },
  );
  it.each(["broken", "a@b", "a".repeat(315) + "@x.invalid"])(
    "rejects invalid or oversized email",
    (email) => {
      expect(validateResetEmail(email)).toEqual({
        email: RESET_PASSWORD_COPY.emailInvalid,
      });
    },
  );
  it("accepts trimmed valid email and preserves sign-in password policy", () => {
    expect(validateResetEmail(" staff@example.invalid ")).toEqual({});
    expect(
      validateLoginCredentials({
        email: "staff@example.invalid",
        password: "short",
      }),
    ).toEqual({});
  });
  it.each([undefined, null, "", [], {}])(
    "rejects missing password %j",
    (password) => {
      expect(validateNewPassword(password)).toEqual({
        newPassword: SET_PASSWORD_COPY.passwordRequired,
      });
    },
  );
  it.each(["x".repeat(11), "\u{1f600}".repeat(6)])(
    "enforces twelve characters",
    (password) => {
      expect(validateNewPassword(password)).toEqual({
        newPassword: SET_PASSWORD_COPY.passwordTooShort,
      });
    },
  );
  it.each([
    "x".repeat(12),
    "x".repeat(1024),
    "  long passphrase  ",
    "\u{1f600}".repeat(12),
  ])("accepts boundary passwords without normalization", (password) => {
    expect(validatePasswordConfirmation(password, password)).toEqual({});
  });
  it("bounds the password and confirmation errors", () => {
    expect(validateNewPassword("x".repeat(1025))).toEqual({
      newPassword: SET_PASSWORD_COPY.passwordTooLong,
    });
    expect(validatePasswordConfirmation("long passphrase", "")).toEqual({
      confirmation: SET_PASSWORD_COPY.confirmationRequired,
    });
    expect(
      validatePasswordConfirmation("long passphrase", "different"),
    ).toEqual({ confirmation: SET_PASSWORD_COPY.confirmationMismatch });
  });
  it("uses a uniform accepted result and local sixty-second cooldown", () => {
    expect(acceptedResetRequest()).toEqual({
      status: "accepted",
      cooldownSeconds: 60,
    });
    expect(resetCooldownRemaining(1000, 1000)).toBe(60);
    expect(resetCooldownRemaining(1000, 1501)).toBe(60);
    expect(resetCooldownRemaining(1000, 61000)).toBe(0);
    expect(resetCooldownRemaining(1000, 90000)).toBe(0);
    expect(resetCooldownRemaining(1000, 0)).toBe(60);
    expect(resetCooldownRemaining(NaN, 0)).toBe(60);
  });
  it("exports account-safe success, expired and retry copy for Part 2B", () => {
    expect(RESET_PASSWORD_COPY.accepted).toBe(
      "If this address belongs to an account, you will receive password-reset instructions. Delivery can take a few minutes. If nothing arrives, contact your administrator.",
    );
    expect(SET_PASSWORD_COPY.successTitle).toBe("Password updated");
    expect(SET_PASSWORD_COPY.expired).toBe(
      "Your password link is no longer active. Request a new link, or contact your administrator.",
    );
    expect(SET_PASSWORD_COPY.failure).toBe(
      "Your password could not be updated. Try again, or request a new link.",
    );
  });
});
