import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  assertLiveTestEnvironment,
  isLiveDatabaseTestEnabled,
} from "@/lib/security/liveTestGate";
import { DEFAULT_GEMINI_MODEL } from "@/lib/transcription/geminiModel";

function loadEnv() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (fs.existsSync(envPath)) {
    try {
      process.loadEnvFile(envPath);
    } catch {
      // Ignore if not supported or malformed
    }
  }
}

const liveDatabaseTestsEnabled = isLiveDatabaseTestEnabled(process.env);

if (liveDatabaseTestsEnabled) {
  loadEnv();
  assertLiveTestEnvironment(
    process.env,
    [
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      "SUPABASE_SERVICE_ROLE_KEY",
    ],
    "Supabase tenant-isolation suite",
  );
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const suite = liveDatabaseTestsEnabled ? describe : describe.skip;

suite("Supabase Database Schema & Tenant Isolation", () => {
  let adminClient: SupabaseClient;
  let anonClient: SupabaseClient;
  let userAClient: SupabaseClient;
  let userBClient: SupabaseClient;

  let userAId: string;
  let userBId: string;
  const uploadedPaths = new Set<string>();
  const userAEmail = `test_tenant_a_${Date.now()}@captiondeck.local`;
  const userBEmail = `test_tenant_b_${Date.now()}@captiondeck.local`;
  const testPassword = "TestPassword123!Safe";

  beforeAll(async () => {
    adminClient = createClient(supabaseUrl!, serviceRoleKey!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    anonClient = createClient(supabaseUrl!, publishableKey!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const createA = await adminClient.auth.admin.createUser({
      email: userAEmail,
      password: testPassword,
      email_confirm: true,
      user_metadata: { display_name: "Tenant User A" },
    });
    if (createA.error) throw createA.error;
    userAId = createA.data.user.id;

    const createB = await adminClient.auth.admin.createUser({
      email: userBEmail,
      password: testPassword,
      email_confirm: true,
      user_metadata: { display_name: "Tenant User B" },
    });
    if (createB.error) throw createB.error;
    userBId = createB.data.user.id;

    userAClient = createClient(supabaseUrl!, publishableKey!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const authA = await userAClient.auth.signInWithPassword({
      email: userAEmail,
      password: testPassword,
    });
    if (authA.error) throw authA.error;

    userBClient = createClient(supabaseUrl!, publishableKey!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const authB = await userBClient.auth.signInWithPassword({
      email: userBEmail,
      password: testPassword,
    });
    if (authB.error) throw authB.error;
  }, 30000);

  afterAll(async () => {
    if (!adminClient) return;
    if (uploadedPaths.size)
      await adminClient.storage
        .from("transcription-audio")
        .remove([...uploadedPaths]);
    if (userAId) {
      await adminClient.from("projects").delete().eq("owner_id", userAId);
      await adminClient.auth.admin.deleteUser(userAId);
    }
    if (userBId) {
      await adminClient.from("projects").delete().eq("owner_id", userBId);
      await adminClient.auth.admin.deleteUser(userBId);
    }
  }, 30000);

  it("ensures unauthenticated (anon) client cannot read from or write to any table or storage bucket", async () => {
    const { data: anonProfiles, error: anonProfilesError } = await anonClient
      .from("profiles")
      .select("*");
    expect(anonProfiles).toBeNull();
    expect(anonProfilesError?.code).toBe("42501");

    const { data: anonProjects, error: anonProjectsError } = await anonClient
      .from("projects")
      .select("*");
    expect(anonProjects).toBeNull();
    expect(anonProjectsError?.code).toBe("42501");

    const { data: anonUsage, error: anonUsageError } = await anonClient
      .from("user_usage_daily")
      .select("*");
    expect(anonUsage).toBeNull();
    expect(anonUsageError?.code).toBe("42501");

    const { data: anonJobs, error: anonJobsError } = await anonClient
      .from("transcription_jobs")
      .select("id, status");
    expect(anonJobs === null || anonJobs.length === 0).toBe(true);
    if (anonJobs === null) expect(anonJobsError).not.toBeNull();

    const { data: anonPresets, error: anonPresetsError } = await anonClient
      .from("caption_presets")
      .select("*");
    expect(anonPresets).toBeNull();
    expect(anonPresetsError?.code).toBe("42501");

    const { error: anonInsertProjectErr } = await anonClient
      .from("projects")
      .insert({ title: "Anon Project" });
    expect(anonInsertProjectErr).not.toBeNull();

    const { data: anonDownload, error: anonDownloadErr } =
      await anonClient.storage
        .from("transcription-audio")
        .download("any/file.wav");
    expect(anonDownload).toBeNull();
    expect(anonDownloadErr).not.toBeNull();

    const { error: anonUploadErr } = await anonClient.storage
      .from("transcription-audio")
      .upload("any/file.wav", Buffer.from("dummy"));
    expect(anonUploadErr).not.toBeNull();
  });

  it("denies anonymous, authenticated self, and authenticated cross-user profile inserts", async () => {
    const { error: anonInsertError } = await anonClient
      .from("profiles")
      .insert({
        id: randomUUID(),
        display_name: "Anonymous insert must fail",
      });
    expect(anonInsertError?.code).toBe("42501");

    const { error: selfInsertError } = await userAClient
      .from("profiles")
      .insert({
        id: userAId,
        display_name: "Self insert must fail",
      });
    expect(selfInsertError?.code).toBe("42501");

    const { error: crossUserInsertError } = await userAClient
      .from("profiles")
      .insert({
        id: userBId,
        display_name: "Cross-user insert must fail",
      });
    expect(crossUserInsertError?.code).toBe("42501");
  });

  it("creates profiles through the signup trigger and preserves owner SELECT and UPDATE", async () => {
    const { data: profileA, error: errA } = await userAClient
      .from("profiles")
      .select("*")
      .eq("id", userAId)
      .single();

    expect(errA).toBeNull();
    expect(profileA).toBeDefined();
    expect(profileA.id).toBe(userAId);

    const ownerDisplayName = "Tenant User A updated";
    const { data: updatedByOwner, error: ownerUpdateError } = await userAClient
      .from("profiles")
      .update({ display_name: ownerDisplayName })
      .eq("id", userAId)
      .select("id, display_name")
      .single();

    expect(ownerUpdateError).toBeNull();
    expect(updatedByOwner?.id).toBe(userAId);
    expect(updatedByOwner?.display_name).toBe(ownerDisplayName);

    const { data: profileBViewingA } = await userBClient
      .from("profiles")
      .select("*")
      .eq("id", userAId);

    expect(profileBViewingA).toEqual([]);

    const { data: updateAProfileByB, error: updateAProfileByBErr } =
      await userBClient
        .from("profiles")
        .update({ display_name: "Defaced by B" })
        .eq("id", userAId)
        .select();

    expect(updateAProfileByB).toEqual([]);
    expect(updateAProfileByBErr).toBeNull();

    const { data: verifyProfileA } = await userAClient
      .from("profiles")
      .select("display_name")
      .eq("id", userAId)
      .single();

    expect(verifyProfileA?.display_name).toBe(ownerDisplayName);
  });

  it("enforces tenant isolation and owner spoofing prevention on projects", async () => {
    const { error: spoofOwnerErr } = await userBClient.from("projects").insert({
      owner_id: userAId,
      title: "User B Spoofing User A",
      caption_document: { version: 1, cues: [] },
    });

    expect(spoofOwnerErr).not.toBeNull();

    const { data: projectA, error: createErr } = await userAClient
      .from("projects")
      .insert({
        owner_id: userAId,
        title: "User A Confidential Video",
        caption_document: { version: 1, cues: [] },
      })
      .select()
      .single();

    expect(createErr).toBeNull();
    expect(projectA).toBeDefined();
    expect(projectA.owner_id).toBe(userAId);

    const { data: userBList } = await userBClient
      .from("projects")
      .select("*")
      .eq("id", projectA.id);

    expect(userBList).toEqual([]);

    const { data: updateData, error: updateError } = await userBClient
      .from("projects")
      .update({ title: "Hacked by B" })
      .eq("id", projectA.id)
      .select();

    expect(updateError).toBeNull();
    expect(updateData).toEqual([]);

    const { data: deleteData, error: deleteError } = await userBClient
      .from("projects")
      .delete()
      .eq("id", projectA.id)
      .select();

    expect(deleteData).toBeNull();
    expect(deleteError?.code).toBe("42501");
    const victim = await adminClient
      .from("projects")
      .select("title,owner_id")
      .eq("id", projectA.id)
      .single();
    expect(victim.error).toBeNull();
    expect(victim.data).toEqual({
      title: "User A Confidential Video",
      owner_id: userAId,
    });
    const ownDelete = await userAClient
      .from("projects")
      .delete()
      .eq("id", projectA.id)
      .select("id");
    expect(ownDelete.error?.code).toBe("42501");
    expect(ownDelete.data).toBeNull();
    expect(
      (
        await adminClient
          .from("projects")
          .select("id")
          .eq("id", projectA.id)
          .single()
      ).data?.id,
    ).toBe(projectA.id);

    const { data: projectB, error: createBErr } = await userBClient
      .from("projects")
      .insert({
        owner_id: userBId,
        title: "User B Legitimate Video",
      })
      .select()
      .single();

    expect(createBErr).toBeNull();
    expect(projectB).toBeDefined();

    const { error: transferOwnerErr } = await userBClient
      .from("projects")
      .update({ owner_id: userAId })
      .eq("id", projectB.id);

    expect(transferOwnerErr?.code).toBe("42501");
    const stillOwned = await adminClient
      .from("projects")
      .select("owner_id")
      .eq("id", projectB.id)
      .single();
    expect(stillOwned.error).toBeNull();
    expect(stillOwned.data?.owner_id).toBe(userBId);
  });

  it("enforces tenant isolation on caption_presets", async () => {
    const { data: presetA, error: createErr } = await userAClient
      .from("caption_presets")
      .insert({
        owner_id: userAId,
        name: "A's Style Preset",
        preset_document: { version: 1 },
      })
      .select()
      .single();

    expect(createErr).toBeNull();
    expect(presetA).toBeDefined();

    const { data: bPresets } = await userBClient
      .from("caption_presets")
      .select("*")
      .eq("id", presetA.id);

    expect(bPresets).toEqual([]);
    const foreignUpdate = await userBClient
      .from("caption_presets")
      .update({ name: "Foreign edit" })
      .eq("id", presetA.id)
      .select("id");
    expect(foreignUpdate.error).toBeNull();
    expect(foreignUpdate.data).toEqual([]);
    const foreignDelete = await userBClient
      .from("caption_presets")
      .delete()
      .eq("id", presetA.id)
      .select("id");
    expect(foreignDelete.error).toBeNull();
    expect(foreignDelete.data).toEqual([]);
    const transfer = await userAClient
      .from("caption_presets")
      .update({ owner_id: userBId })
      .eq("id", presetA.id);
    expect(transfer.error?.code).toBe("42501");
    const unchanged = await adminClient
      .from("caption_presets")
      .select("name,owner_id")
      .eq("id", presetA.id)
      .single();
    expect(unchanged.error).toBeNull();
    expect(unchanged.data).toEqual({
      name: "A's Style Preset",
      owner_id: userAId,
    });
  });

  it("enforces read-only daily usage isolation and prevents direct client writes", async () => {
    const today = new Date().toISOString().split("T")[0];

    const { error: directWriteErr } = await userAClient
      .from("user_usage_daily")
      .insert({
        user_id: userAId,
        usage_date: today,
        reserved_count: 999,
      });

    expect(directWriteErr).not.toBeNull();

    await adminClient.from("user_usage_daily").upsert({
      user_id: userAId,
      usage_date: today,
      reserved_count: 1,
      completed_count: 1,
      reserved_audio_bytes: 5000000,
      completed_audio_bytes: 5000000,
    });

    const { data: aUsage } = await userAClient
      .from("user_usage_daily")
      .select("*")
      .eq("user_id", userAId);

    expect(aUsage?.length).toBe(1);
    expect(aUsage?.[0].reserved_count).toBe(1);

    const { data: bViewingAUsage } = await userBClient
      .from("user_usage_daily")
      .select("*")
      .eq("user_id", userAId);

    expect(bViewingAUsage).toEqual([]);
  });

  it("prevents signed-in users from inserting directly into transcription_jobs and enforces active job constraint", async () => {
    const { data: project } = await userAClient
      .from("projects")
      .select("id")
      .eq("owner_id", userAId)
      .single();

    expect(project).toBeDefined();
    if (!project) throw new Error("Expected project to be defined");

    const { error: clientInsertJobErr } = await userAClient
      .from("transcription_jobs")
      .insert({
        owner_id: userAId,
        project_id: project.id,
        audio_path: `${userAId}/${project.id}/direct_job/audio.wav`,
        expected_audio_bytes: 1024000,
        status: "reserved",
        model: DEFAULT_GEMINI_MODEL,
      });

    expect(clientInsertJobErr).not.toBeNull();

    const { data: job1, error: job1Err } = await adminClient
      .from("transcription_jobs")
      .insert({
        owner_id: userAId,
        project_id: project.id,
        audio_path: `${userAId}/${project.id}/job1/audio.wav`,
        expected_audio_bytes: 1024000,
        status: "processing",
        model: DEFAULT_GEMINI_MODEL,
      })
      .select()
      .single();

    expect(job1Err).toBeNull();
    expect(job1).toBeDefined();

    const { data: aJobs } = await userAClient
      .from("transcription_jobs")
      .select("id, owner_id, project_id, status, model, expected_audio_bytes")
      .eq("id", job1.id);
    expect(aJobs?.length).toBe(1);

    const { data: bJobs } = await userBClient
      .from("transcription_jobs")
      .select("id, owner_id, project_id, status, model, expected_audio_bytes")
      .eq("id", job1.id);
    expect(bJobs).toEqual([]);

    const { error: duplicateActiveJobErr } = await adminClient
      .from("transcription_jobs")
      .insert({
        owner_id: userAId,
        project_id: project.id,
        audio_path: `${userAId}/${project.id}/job2/audio.wav`,
        expected_audio_bytes: 2048000,
        status: "queued",
        model: DEFAULT_GEMINI_MODEL,
      });

    expect(duplicateActiveJobErr).not.toBeNull();
    expect(duplicateActiveJobErr?.code).toBe("23505");

    await adminClient
      .from("transcription_jobs")
      .update({ status: "completed" })
      .eq("id", job1.id);

    const { data: job2AfterComplete, error: job2Err } = await adminClient
      .from("transcription_jobs")
      .insert({
        owner_id: userAId,
        project_id: project.id,
        audio_path: `${userAId}/${project.id}/job2/audio.wav`,
        expected_audio_bytes: 2048000,
        status: "reserved",
        model: DEFAULT_GEMINI_MODEL,
      })
      .select()
      .single();

    expect(job2Err).toBeNull();
    expect(job2AfterComplete).toBeDefined();
  });

  it("strictly rejects direct client storage uploads and only allows server-issued signed upload URLs", async () => {
    const dummyAudioBuffer = Buffer.from("RIFFWAVEfmt DATAtestaudiobytes");
    const filePathA = `${userAId}/proj/job/test.wav`;

    const { error: directUploadAErr } = await userAClient.storage
      .from("transcription-audio")
      .upload(filePathA, dummyAudioBuffer, { contentType: "audio/wav" });

    expect(directUploadAErr).not.toBeNull();

    const { error: directUploadBErr } = await userBClient.storage
      .from("transcription-audio")
      .upload(filePathA, dummyAudioBuffer, { contentType: "audio/wav" });

    expect(directUploadBErr).not.toBeNull();

    const { data: signedUploadData, error: signedUploadErr } =
      await adminClient.storage
        .from("transcription-audio")
        .createSignedUploadUrl(filePathA);

    expect(signedUploadErr).toBeNull();
    expect(signedUploadData?.signedUrl).toBeDefined();
    expect(signedUploadData?.token).toBeDefined();

    const { error: uploadViaTokenErr } = await userAClient.storage
      .from("transcription-audio")
      .uploadToSignedUrl(filePathA, signedUploadData!.token, dummyAudioBuffer, {
        contentType: "audio/wav",
      });

    expect(uploadViaTokenErr).toBeNull();
    uploadedPaths.add(filePathA);

    const { data: bDownload, error: bDownloadErr } = await userBClient.storage
      .from("transcription-audio")
      .download(filePathA);

    expect(bDownload).toBeNull();
    expect(bDownloadErr).not.toBeNull();

    const { data: adminDownload, error: adminDownloadErr } =
      await adminClient.storage.from("transcription-audio").download(filePathA);

    expect(adminDownloadErr).toBeNull();
    expect(adminDownload).toBeDefined();

    for (const client of [userAClient, userBClient]) {
      const listed = await client.storage
        .from("transcription-audio")
        .list(`${userAId}/proj/job`);
      expect(listed.error !== null || (listed.data ?? []).length === 0).toBe(
        true,
      );
      const updated = await client.storage
        .from("transcription-audio")
        .update(filePathA, Buffer.from("overwrite"), {
          contentType: "audio/wav",
        });
      expect(updated.error).not.toBeNull();
      const upserted = await client.storage
        .from("transcription-audio")
        .upload(filePathA, Buffer.from("upsert"), {
          contentType: "audio/wav",
          upsert: true,
        });
      expect(upserted.error).not.toBeNull();
      const removed = await client.storage
        .from("transcription-audio")
        .remove([filePathA]);
      expect(removed.error !== null || (removed.data ?? []).length === 0).toBe(
        true,
      );
      const retained = await adminClient.storage
        .from("transcription-audio")
        .download(filePathA);
      expect(retained.error).toBeNull();
      expect(Buffer.from(await retained.data!.arrayBuffer())).toEqual(
        dummyAudioBuffer,
      );
    }
    await adminClient.storage.from("transcription-audio").remove([filePathA]);
    uploadedPaths.delete(filePathA);
  });

  it("denies internal tables, hidden job columns and direct sequence Data API access", async () => {
    for (const client of [anonClient, userAClient, userBClient]) {
      for (const table of [
        "cleanup_run_history",
        "transcription_reservation_config",
        "transcription_storage_capacity",
        "transcription_reservation_attempts",
        "transcription_execution_config",
        "transcription_execution_slots",
      ]) {
        const result = await client.from(table).select("*");
        expect(result.data, table).toBeNull();
        expect(result.error?.code, table).toBe("42501");
      }
      const hidden = await client
        .from("transcription_jobs")
        .select("audio_path,lease_owner,cleanup_claim_token,result_document");
      expect(hidden.data).toBeNull();
      expect(hidden.error?.code).toBe("42501");
      // REST denial is only a Data API assertion. Actual sequence ACLs/effective
      // privileges are reported by phase5_stage_a_readonly.sql, not proven here.
      const sequence = await client
        .from("transcription_reservation_attempts_id_seq")
        .select("*");
      expect(sequence.data).toBeNull();
      expect(sequence.error).not.toBeNull();
    }
  });
});
