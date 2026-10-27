import { describe, expect, it } from "vitest";
import { CONTINUE_COPY, LINK_ERROR_COPY } from "./authPageCopy";
import { RESET_PASSWORD_COPY, SET_PASSWORD_COPY } from "./passwordState";
describe("auth page copy", () => {
  it("exports the exact Continue descriptions and labels", () => {
    expect(CONTINUE_COPY.title).toBe("Continue to CaptionDeck");
    expect(CONTINUE_COPY.recovery).toBe("Continue to reset your password.");
    expect(CONTINUE_COPY.invite).toBe(
      "Your administrator invited you to CaptionDeck. Continue to set your password.",
    );
    expect(CONTINUE_COPY.submit).toBe("Continue");
    expect(CONTINUE_COPY.pending).toBe("Checking link\u2026");
  });
  it("exports safe invalid/network/invite copy and reuses existing shared text", () => {
    expect(LINK_ERROR_COPY.title).toBe("This link cannot be used");
    expect(LINK_ERROR_COPY.invalid).toBe(
      "This link may have expired or already been used. Request a new password link, or contact your administrator.",
    );
    expect(LINK_ERROR_COPY.network).toBe(
      "We could not check this link. Try again, or request a new link.",
    );
    expect(LINK_ERROR_COPY.invite).toBe(
      "Ask your administrator to send a new invitation.",
    );
    expect(CONTINUE_COPY.back).toBe(RESET_PASSWORD_COPY.back);
    expect(LINK_ERROR_COPY.request).toBe(SET_PASSWORD_COPY.requestLink);
  });
});
