import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getPublicSupabaseConfig } from "./config";
import { serialize } from "cookie";
import type { CookieOptions } from "@supabase/ssr";

export async function createClient() {
  const cookieStore = await cookies();
  const { url, publishableKey } = getPublicSupabaseConfig();

  return createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch {
          // Ignored when called from Server Component
        }
      },
    },
  });
}

/** Sign-out only. The shared adapter above deliberately remains unchanged. */
export async function createSignOutClient() {
  const cookieStore = await cookies();
  const { url, publishableKey } = getPublicSupabaseConfig();
  const shadow = new Map(cookieStore.getAll().map(cookie => [cookie.name, cookie.value]));
  const pending = new Map<string, { name: string; value: string; options: CookieOptions }>();
  const client = createServerClient(url, publishableKey, {
    cookies: {
      getAll: () => [...shadow].map(([name, value]) => ({ name, value })),
      setAll: changes => {
        for (const { name, value, options } of changes) {
          shadow.set(name, value);
          pending.set(name, { name, value, options: { ...options } });
        }
      },
    },
  });
  return {
    auth: {
      async signOut(options: { scope: "local" }) {
        try {
          const result = await client.auth.signOut(options);
          if (result.error && ![401, 403, 404].includes(result.error.status ?? 0)) return result;
          const batch = [...pending.values()];
          // Validate the complete accumulated batch before the first response write.
          // No await, callback or SDK operation can interrupt the final write batch.
          for (const cookie of batch) serialize(cookie.name, cookie.value, cookie.options);
          for (const cookie of batch) cookieStore.set(cookie.name, cookie.value, cookie.options);
          return { error: null };
        } finally {
          // Includes returned errors, rejected fetches and exceptions after setAll.
          pending.clear();
        }
      },
    },
  };
}
