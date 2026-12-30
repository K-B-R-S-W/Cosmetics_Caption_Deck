import "server-only";

import type { User } from "@supabase/supabase-js";

import { createClient } from "@/lib/supabase/server";
import { isAuthOutage } from "./authOutage";

type UserVerifier = {
  auth: {
    getUser: () => Promise<{
      data: { user: User | null };
      error: unknown;
    }>;
  };
};

export class AuthenticationRequiredError extends Error {
  readonly code = "AUTH_REQUIRED";
  readonly status = 401;

  constructor() {
    super("Authentication required");
    this.name = "AuthenticationRequiredError";
  }
}

/** The sign-in service could not say who this is. Not the same as being signed out: trying again helps. */
export class AuthUnavailableError extends Error {
  readonly code = "AUTH_UNAVAILABLE";
  readonly status = 503;

  constructor() {
    super("Sign-in check unavailable");
    this.name = "AuthUnavailableError";
  }
}

/** Waits before asking again when the sign-in service does not answer. */
const RETRY_WAITS_MS = [150, 500];

export async function verifyUser(client: UserVerifier): Promise<User> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const { data, error } = await client.auth.getUser();
      if (!error && data.user?.id) return data.user;
      if (!isAuthOutage(error)) throw new AuthenticationRequiredError();
    } catch (error) {
      if (error instanceof AuthenticationRequiredError) throw error;
    }
    if (attempt >= RETRY_WAITS_MS.length) throw new AuthUnavailableError();
    await new Promise((resolve) => setTimeout(resolve, RETRY_WAITS_MS[attempt]));
  }
}

export async function requireVerifiedUser(): Promise<User> {
  return verifyUser(await createClient());
}
