import { describe, expect, it } from "vitest";
import {
  getLoginStateMessage,
  hasLoginFieldErrors,
  isLoginFailureState,
  LOGIN_STATES,
  shouldClearPassword,
  validateLoginCredentials,
} from "./loginState";

describe("loginState", () => {
  it("defines every deterministic shell state", () => {
    expect(LOGIN_STATES).toEqual([
      "idle",
      "loading",
      "invalid-credentials",
      "rate-limited",
      "network-error",
      "shell-unavailable",
    ]);
  });

  it.each([
    [{ email: "", password: "" }, { email: "Enter your email address.", password: "Enter your password." }],
    [{ email: "not-an-email", password: "secret" }, { email: "Enter a valid email address." }],
    [{ email: " editor@cosmetics.lk ", password: "secret" }, {}],
  ])("validates credentials without side effects", (credentials, expected) => {
    const result = validateLoginCredentials(credentials);
    expect(result).toEqual(expected);
    expect(hasLoginFieldErrors(result)).toBe(Object.keys(expected).length > 0);
  });

  it("uses generic, non-enumerating failure copy", () => {
    for (const state of LOGIN_STATES) {
      const copy = getLoginStateMessage(state);
      if (copy) {
        expect(copy).not.toMatch(
          /account (?:exists|does not exist)|unknown email/i,
        );
      }
    }
    expect(getLoginStateMessage("idle")).toBeNull();
    expect(getLoginStateMessage("loading")).toBe("Signing in…");
  });

  it.each([
    ["invalid-credentials", true],
    ["rate-limited", true],
    ["network-error", true],
    ["shell-unavailable", true],
    ["idle", false],
    ["loading", false],
    ["success", false],
  ])("recognizes failure state %s", (value, expected) => {
    expect(isLoginFailureState(value)).toBe(expected);
  });

  it.each([
    ["invalid-credentials", true],
    ["rate-limited", true],
    ["network-error", true],
    ["shell-unavailable", false],
  ] as const)("password clearing for %s is %s", (state, expected) => {
    expect(shouldClearPassword(state)).toBe(expected);
  });
});
