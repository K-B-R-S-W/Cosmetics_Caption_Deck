import { readFileSync } from "node:fs";
import { resolve } from "node:path";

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

  it("passes literal public environment references from the browser client", () => {
    const source = readFileSync(
      resolve(process.cwd(), "lib/supabase/client.ts"),
      "utf8",
    );

    expect(source).toContain(
      "NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL",
    );
    expect(source).toContain(
      "process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    );
    expect(source).not.toContain("getPublicSupabaseConfig();");
  });
});
