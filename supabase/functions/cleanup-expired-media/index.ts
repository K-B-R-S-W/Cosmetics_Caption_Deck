import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

interface CleanupPayload {
  forceFailure?: boolean;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const enc = new TextEncoder();
  const aBytes = enc.encode(a);
  const bBytes = enc.encode(b);
  if (aBytes.byteLength !== bBytes.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.byteLength; i++) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

Deno.serve(async (req: Request) => {
  const expectedSecret = Deno.env.get("CLEANUP_SECRET");
  if (!expectedSecret) {
    return new Response(
      JSON.stringify({ error: "CLEANUP_SECRET is not configured on server" }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      }
    );
  }

  const authHeader = req.headers.get("Authorization");
  const expectedBearer = `Bearer ${expectedSecret}`;

  if (!authHeader || !constantTimeEqual(authHeader, expectedBearer)) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const forceFailure =
    req.headers.get("x-force-failure") === "true" ||
    (req.method === "POST" &&
      (await req
        .clone()
        .json()
        .catch(() => ({} as CleanupPayload))
      )?.forceFailure === true);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(
      JSON.stringify({ error: "Supabase credentials not configured in environment" }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      }
    );
  }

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
    const { data: cleanedJobs, error: rpcErr } = await supabase.rpc(
      "cleanup_expired_jobs",
      { p_batch_size: 50 }
    );

    if (rpcErr) throw rpcErr;

    const pathsToDelete: string[] = [];
    for (const job of cleanedJobs || []) {
      if (job.audio_path_to_delete) {
        pathsToDelete.push(job.audio_path_to_delete);
      }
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
        jobs_expired: cleanedJobs?.length || 0,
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
