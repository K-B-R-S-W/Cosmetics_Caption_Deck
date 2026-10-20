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
    const { data: anonProfiles } = await anonClient.from("profiles").select("*");
    expect(anonProfiles).toEqual([]);

    const { data: anonProjects } = await anonClient.from("projects").select("*");
    expect(anonProjects).toEqual([]);

    const { data: anonUsage } = await anonClient.from("user_usage_daily").select("*");
    expect(anonUsage).toEqual([]);

    const { data: anonJobs, error: anonJobsError } = await anonClient
      .from("transcription_jobs")
      .select("id, status");
    expect(anonJobs === null || anonJobs.length === 0).toBe(true);
    if (anonJobs === null) expect(anonJobsError).not.toBeNull();

    const { data: anonPresets } = await anonClient.from("caption_presets").select("*");
    expect(anonPresets).toEqual([]);

    const { error: anonInsertProjectErr } = await anonClient
      .from("projects")
      .insert({ title: "Anon Project" });
    expect(anonInsertProjectErr).not.toBeNull();

    const { data: anonDownload, error: anonDownloadErr } = await anonClient.storage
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
    const { error: anonInsertError } = await anonClient.from("profiles").insert({
      id: randomUUID(),
      display_name: "Anonymous insert must fail",
    });
    expect(anonInsertError?.code).toBe("42501");

    const { error: selfInsertError } = await userAClient.from("profiles").insert({
      id: userAId,
      display_name: "Self insert must fail",
    });
    expect(selfInsertError?.code).toBe("42501");

    const { error: crossUserInsertError } = await userAClient.from("profiles").insert({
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

    const { data: updateAProfileByB, error: updateAProfileByBErr } = await userBClient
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
    const { error: spoofOwnerErr } = await userBClient
      .from("projects")
      .insert({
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

    const { data: updateData } = await userBClient
      .from("projects")
      .update({ title: "Hacked by B" })
      .eq("id", projectA.id)
      .select();

    expect(updateData).toEqual([]);

    const { data: deleteData } = await userBClient
      .from("projects")
      .delete()
      .eq("id", projectA.id)
      .select();

    expect(deleteData).toEqual([]);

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

    expect(transferOwnerErr).not.toBeNull();
  });

  it("enforces tenant isolation on caption_presets", async () => {
    const { data: presetA, error: createErr } = await userAClient
      .from("caption_presets")
      .insert({
        owner_id: userAId,
        name: "A's Style Preset",
        preset_document: { fontSize: 24 },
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

    const { data: signedUploadData, error: signedUploadErr } = await adminClient.storage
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

    const { data: bDownload, error: bDownloadErr } = await userBClient.storage
      .from("transcription-audio")
      .download(filePathA);

    expect(bDownload).toBeNull();
    expect(bDownloadErr).not.toBeNull();

    const { data: adminDownload, error: adminDownloadErr } = await adminClient.storage
      .from("transcription-audio")
      .download(filePathA);

    expect(adminDownloadErr).toBeNull();
    expect(adminDownload).toBeDefined();

    await adminClient.storage.from("transcription-audio").remove([filePathA]);
  });
});
