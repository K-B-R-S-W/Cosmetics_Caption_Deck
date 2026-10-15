import "server-only";

import type { User } from "@supabase/supabase-js";

import { createClient } from "@/lib/supabase/server";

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

export async function verifyUser(client: UserVerifier): Promise<User> {
  try {
    const { data, error } = await client.auth.getUser();
    if (error || !data.user?.id) throw new AuthenticationRequiredError();
    return data.user;
  } catch (error) {
    if (error instanceof AuthenticationRequiredError) throw error;
    throw new AuthenticationRequiredError();
  }
}

export async function requireVerifiedUser(): Promise<User> {
  return verifyUser(await createClient());
}
