import { RESET_PASSWORD_COPY, SET_PASSWORD_COPY } from "./passwordState";

export const CONTINUE_COPY = {
  title: "Continue to CaptionDeck",
  recovery: "Continue to reset your password.",
  invite:
    "Your administrator invited you to CaptionDeck. Continue to set your password.",
  submit: "Continue",
  pending: "Checking link…",
  back: RESET_PASSWORD_COPY.back,
} as const;

export const LINK_ERROR_COPY = {
  title: "This link cannot be used",
  invalid:
    "This link may have expired or already been used. Request a new password link, or contact your administrator.",
  network: "We could not check this link. Try again, or request a new link.",
  invite: "Ask your administrator to send a new invitation.",
  request: SET_PASSWORD_COPY.requestLink,
  back: RESET_PASSWORD_COPY.back,
} as const;
