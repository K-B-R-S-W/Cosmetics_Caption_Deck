import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import {
  assertLiveTestEnvironment,
  isLiveDatabaseTestEnabled,
} from "@/lib/security/liveTestGate";

function loadLocalEnvironment(): void {
  const environmentPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(environmentPath)) return;
  try {
    process.loadEnvFile(environmentPath);
  } catch {
    // The shared live-test gate reports missing variables without printing values.
  }
}

const liveEnabled = isLiveDatabaseTestEnabled(process.env);
if (liveEnabled) {
  loadLocalEnvironment();
  assertLiveTestEnvironment(
    process.env,
    [
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      "SUPABASE_SERVICE_ROLE_KEY",
    ],
    "Caption preset live suite",
  );
}

const suite = liveEnabled ? describe : describe.skip;

suite("Phase 3 caption preset constraints and tenant isolation", () => {
  let admin: SupabaseClient;
  let ownerClient: SupabaseClient;
  let otherClient: SupabaseClient;
  let ownerId = "";
  let otherId = "";
  const runId = `${Date.now()}`;
  const password = "CaptionPresetTest123!";

  beforeAll(async () => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
    admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const owner = await admin.auth.admin.createUser({
      email: `preset_owner_${runId}@captiondeck.local`,
      password,
      email_confirm: true,
    });
    if (owner.error) throw owner.error;
    ownerId = owner.data.user.id;
    const other = await admin.auth.admin.createUser({
      email: `preset_other_${runId}@captiondeck.local`,
      password,
      email_confirm: true,
    });
    if (other.error) throw other.error;
    otherId = other.data.user.id;

    ownerClient = createClient(url, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    otherClient = createClient(url, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const ownerSignIn = await ownerClient.auth.signInWithPassword({
      email: `preset_owner_${runId}@captiondeck.local`,
      password,
    });
    if (ownerSignIn.error) throw ownerSignIn.error;
    const otherSignIn = await otherClient.auth.signInWithPassword({
      email: `preset_other_${runId}@captiondeck.local`,
      password,
    });
    if (otherSignIn.error) throw otherSignIn.error;
  }, 30_000);

  afterAll(async () => {
    if (!admin) return;
    if (ownerId) {
      await admin.from("caption_presets").delete().eq("owner_id", ownerId);
      await admin.auth.admin.deleteUser(ownerId);
    }
    if (otherId) {
      await admin.from("caption_presets").delete().eq("owner_id", otherId);
      await admin.auth.admin.deleteUser(otherId);
    }
  }, 30_000);

  it("denies cross-user read, rename, and delete", async () => {
    const created = await ownerClient.from("caption_presets").insert({
      owner_id: ownerId,
      name: "Owner only",
      preset_document: { version: 1 },
    }).select("id").single();
    expect(created.error).toBeNull();

    const foreignRead = await otherClient.from("caption_presets")
      .select("id").eq("id", created.data!.id);
    expect(foreignRead.data).toEqual([]);
    const foreignRename = await otherClient.from("caption_presets")
      .update({ name: "Foreign rename" }).eq("id", created.data!.id).select("id");
    expect(foreignRename.data).toEqual([]);
    const foreignDelete = await otherClient.from("caption_presets")
      .delete().eq("id", created.data!.id).select("id");
    expect(foreignDelete.data).toEqual([]);
  });

  it("rejects invalid names, oversized documents, and bad versions", async () => {
    for (const name of ["", "   ", "x".repeat(61)]) {
      const result = await ownerClient.from("caption_presets").insert({
        owner_id: ownerId,
        name,
        preset_document: { version: 1 },
      });
      expect(result.error?.code).toBe("23514");
    }
    const oversized = await ownerClient.from("caption_presets").insert({
      owner_id: ownerId,
      name: "Oversized",
      preset_document: { version: 1, padding: "x".repeat(16_384) },
    });
    expect(oversized.error?.code).toBe("23514");

    for (const presetDocument of [{}, { version: "1" }, []]) {
      const result = await ownerClient.from("caption_presets").insert({
        owner_id: ownerId,
        name: `Bad version ${JSON.stringify(presetDocument)}`.slice(0, 60),
        preset_document: presetDocument,
      });
      expect(result.error?.code).toBe("23514");
    }
  });

  it("enforces the 50-preset owner cap for direct browser inserts", async () => {
    await admin.from("caption_presets").delete().eq("owner_id", ownerId);
    const rows = Array.from({ length: 50 }, (_, index) => ({
      owner_id: ownerId,
      name: `Preset ${String(index + 1).padStart(2, "0")}`,
      preset_document: { version: 1 },
    }));
    const inserted = await ownerClient.from("caption_presets").insert(rows);
    expect(inserted.error).toBeNull();

    const overLimit = await ownerClient.from("caption_presets").insert({
      owner_id: ownerId,
      name: "Preset 51",
      preset_document: { version: 1 },
    });
    expect(overLimit.error?.code).toBe("23514");
    const count = await admin.from("caption_presets")
      .select("id", { count: "exact", head: true }).eq("owner_id", ownerId);
    expect(count.count).toBe(50);
  });
});
