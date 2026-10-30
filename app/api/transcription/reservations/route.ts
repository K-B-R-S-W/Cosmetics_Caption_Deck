import type { User } from "@supabase/supabase-js";
import { readControlJson } from "@/lib/security/controlBody";
import { reportServer } from "@/lib/monitoring/server";

import { withVerifiedUser } from "@/lib/auth/routeHandler";
import { createAdminClient } from "@/lib/supabase/admin";
import { selectGeminiModel } from "@/lib/transcription/geminiModel";
import {
  parseReservationRequest,
  reserveTranscriptionUpload,
  TRANSCRIPTION_AUDIO_BUCKET,
  type ReservationDependencies,
  type ReservationRequest,
} from "@/lib/transcription/reservation";

type VerifyUser = () => Promise<User>;
type ReserveUpload = (
  request: ReservationRequest,
  userId: string,
) => ReturnType<typeof reserveTranscriptionUpload>;

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

async function reserveWithSupabase(
  request: ReservationRequest,
  userId: string,
) {
  const admin = createAdminClient();
  const dependencies: ReservationDependencies = {
    uploadStillAllowed: async (jobId, projectId, ownerId) => {
      const { data: project, error: projectError } = await admin.from("projects")
        .select("id").eq("id", projectId).eq("owner_id", ownerId)
        .is("deletion_requested_at", null).maybeSingle();
      if (projectError) throw new Error("UPLOAD_RECHECK_FAILED");
      if (!project) return false;
      const { data: job, error: jobError } = await admin.from("transcription_jobs")
        .select("id,upload_deadline_at").eq("id", jobId).eq("project_id", projectId).eq("owner_id", ownerId)
        .in("status", ["reserved", "uploading"]).maybeSingle();
      if (jobError) throw new Error("UPLOAD_RECHECK_FAILED");
      return Boolean(job && Date.parse(job.upload_deadline_at) > Date.now());
    },
    reserveJob: async (input) => {
      const { data, error } = await admin
        .rpc("reserve_transcription_media", {
          p_user_id: input.userId,
          p_project_id: input.projectId,
          p_expected_audio_bytes: input.expectedAudioBytes,
          p_idempotency_key: input.idempotencyKey,
          p_model: input.model,
          p_source_bytes: input.source?.sourceBytes,
          p_source_type: input.source?.sourceType,
          p_duration_seconds: input.source?.durationSeconds,
        })
        .single();
      return { data, error } as Awaited<
        ReturnType<ReservationDependencies["reserveJob"]>
      >;
    },
    createSignedUploadToken: async (path) => {
      const { data, error } = await admin.storage
        .from(TRANSCRIPTION_AUDIO_BUCKET)
        .createSignedUploadUrl(path, { upsert: false });
      return { data, error };
    },
  };

  return reserveTranscriptionUpload(
    request,
    userId,
    selectGeminiModel(process.env.GEMINI_MODEL),
    dependencies,
  );
}

export function createReservationPost(options?: {
  verify?: VerifyUser;
  reserve?: ReserveUpload;
}) {
  const reserve = options?.reserve ?? reserveWithSupabase;

  return withVerifiedUser(async (request, user) => {
    let body: unknown;
    try {
      body = await readControlJson(request);
    } catch {
      return Response.json(
        { error: "Invalid JSON body", errorCode: "INVALID_JSON" },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const parsed = parseReservationRequest(body);
    if (!parsed) {
      return Response.json(
        {
          error: "The reservation request is invalid",
          errorCode: "INVALID_RESERVATION_REQUEST",
        },
        { status: 422, headers: NO_STORE_HEADERS },
      );
    }

    const result = await reserve(parsed, user.id);
    if (result.status >= 400) await reportServer("reservation_shared", { code: "RESERVATION_FAILED", stage: "reservation", key_mode: "shared", providerStatus: result.status });
    return Response.json(result.body, {
      status: result.status,
      headers: NO_STORE_HEADERS,
    });
  }, options?.verify);
}

export const POST = createReservationPost();
