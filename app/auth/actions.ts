"use server";

import { redirect } from "next/navigation";

import {
  mapSupabaseLoginError,
  validateLoginCredentials,
  type LoginAuthenticationResult,
  type LoginCredentials,
} from "@/lib/auth/loginState";
import { sanitizeRedirectTarget } from "@/lib/auth/redirectTarget";
import { createClient, createSignOutClient } from "@/lib/supabase/server";

export async function authenticateWithPassword(
  credentials: LoginCredentials,
  requestedRedirect = "/projects",
): Promise<LoginAuthenticationResult> {
  const email = credentials.email.trim();
  const password = credentials.password;
  const validation = validateLoginCredentials({ email, password });

  if (
    validation.email ||
    validation.password ||
    email.length > 320 ||
    password.length > 1024
  ) {
    return "invalid-credentials";
  }

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error || !data.user || !data.session) {
      return mapSupabaseLoginError({
        code: error?.code,
        status: error?.status,
      });
    }

    return {
      status: "success",
      redirectTo: sanitizeRedirectTarget(requestedRedirect),
    };
  } catch {
    return "network-error";
  }
}

export async function signOut(): Promise<never> {
  try {
    const supabase = await createSignOutClient();
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) throw new Error("SIGN_OUT_FAILED");
  } catch {
    // Do not send provider diagnostics or identifiers through a server action.
    throw new Error("SIGN_OUT_FAILED");
  }
  redirect("/login");
}
