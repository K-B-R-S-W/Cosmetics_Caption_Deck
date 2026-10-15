import { describe, expect, it } from "vitest";

import { getPublicSupabaseConfig } from "./config";

describe("getPublicSupabaseConfig", () => {
  it("returns the public URL and publishable key", () => {
    expect(
      getPublicSupabaseConfig({
        NEXT_PUBLIC_SUPABASE_URL: "https://captiondeck.test",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "publishable-test-key",
      }),
    ).toEqual({
      url: "https://captiondeck.test",
      publishableKey: "publishable-test-key",
    });
  });

  it("does not fall back to the legacy anon key", () => {
    expect(() =>
      getPublicSupabaseConfig({
        NEXT_PUBLIC_SUPABASE_URL: "https://captiondeck.test",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "legacy-anon-key",
      }),
    ).toThrow(/NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY/);
  });
});
