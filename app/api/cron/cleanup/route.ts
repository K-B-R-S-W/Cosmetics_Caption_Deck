import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization") || "";
  const expectedSecret =
    process.env.CLEANUP_SECRET || "captiondeck-cleanup-vault-secret";

  if (!authHeader.includes(expectedSecret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: { forceFailure?: boolean } = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const forceFailure =
    req.headers.get("x-force-failure") === "true" || body.forceFailure === true;

  const supabase = createAdminClient();

  if (forceFailure) {
    await supabase.from("cleanup_run_history").insert({
      job_type: "edge_storage_cleanup",
      status: "failed",
      items_processed: 0,
      error_details: { reason: "Forced failure for recovery test" },
      executed_at: new Date().toISOString(),
    });

    return NextResponse.json(
      { error: "Simulated cleanup failure for recovery testing" },
      { status: 500 }
    );
  }

  try {
    const { data: expiredJobs, error: fetchErr } = await supabase
      .from("transcription_jobs")
      .select("id, audio_path, owner_id, expected_audio_bytes, created_at, status")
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
        .update({ status: "expired", updated_at: new Date().toISOString() })
        .in("id", jobIdsToMarkExpired);
    }

    await supabase.from("cleanup_run_history").insert({
      job_type: "edge_storage_cleanup",
      status: "completed",
      items_processed: deletedFilesCount,
      error_details: null,
      executed_at: new Date().toISOString(),
    });

    return NextResponse.json({
      success: true,
      items_processed: deletedFilesCount,
      jobs_expired: jobIdsToMarkExpired.length,
    });
  } catch (err: any) {
    await supabase.from("cleanup_run_history").insert({
      job_type: "edge_storage_cleanup",
      status: "failed",
      items_processed: 0,
      error_details: { message: err?.message || String(err) },
      executed_at: new Date().toISOString(),
    });

    return NextResponse.json(
      { error: err?.message || String(err) },
      { status: 500 }
    );
  }
}
