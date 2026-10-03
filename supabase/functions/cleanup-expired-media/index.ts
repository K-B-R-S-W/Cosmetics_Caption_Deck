import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

interface CleanupPayload {
  forceFailure?: boolean;
}

Deno.serve(async (req: Request) => {
  const authHeader = req.headers.get("Authorization");
  const expectedSecret = Deno.env.get("CLEANUP_SECRET") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!authHeader || (expectedSecret && !authHeader.includes(expectedSecret))) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const forceFailure =
    req.headers.get("x-force-failure") === "true" ||
    (req.method === "POST" && (await req.clone().json().catch(() => ({}))).forceFailure === true);

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, serviceRoleKey);

  if (forceFailure) {
    await supabase.from("cleanup_run_history").insert({
      job_type: "edge_storage_cleanup",
      status: "failed",
      items_processed: 0,
      error_details: { reason: "Forced failure for recovery test" },
    });
    return new Response(
      JSON.stringify({ error: "Simulated failure requested for recovery testing" }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      }
    );
  }

  try {
    const { data: expiredJobs, error: fetchErr } = await supabase
      .from("transcription_jobs")
      .select("id, audio_path, owner_id, expected_audio_bytes, status")
      .or("expires_at.lt.now(),status.eq.expired")
      .neq("status", "completed");

    if (fetchErr) throw fetchErr;

    const pathsToDelete: string[] = [];
    const jobIdsToMarkExpired: string[] = [];

    for (const job of expiredJobs || []) {
      if (job.audio_path) {
        pathsToDelete.push(job.audio_path);
      }
      jobIdsToMarkExpired.push(job.id);
    }

    let deletedFilesCount = 0;
    if (pathsToDelete.length > 0) {
      const { data: removed, error: removeErr } = await supabase.storage
        .from("transcription-audio")
        .remove(pathsToDelete);

      if (removeErr) {
        console.error("Storage delete error:", removeErr);
      } else {
        deletedFilesCount = removed?.length || 0;
      }
    }

    if (jobIdsToMarkExpired.length > 0) {
      await supabase
        .from("transcription_jobs")
        .update({ status: "expired" })
        .in("id", jobIdsToMarkExpired);
    }

    await supabase.from("cleanup_run_history").insert({
      job_type: "edge_storage_cleanup",
      status: "completed",
      items_processed: deletedFilesCount,
      error_details: null,
    });

    return new Response(
      JSON.stringify({
        success: true,
        items_processed: deletedFilesCount,
        jobs_expired: jobIdsToMarkExpired.length,
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }
    );
  } catch (err: any) {
    await supabase.from("cleanup_run_history").insert({
      job_type: "edge_storage_cleanup",
      status: "failed",
      items_processed: 0,
      error_details: { message: err?.message || String(err) },
    });

    return new Response(JSON.stringify({ error: err?.message || String(err) }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
});
