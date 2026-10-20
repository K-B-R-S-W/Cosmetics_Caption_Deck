import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  extractNumericUpstreamStatus,
  safeExecutorError,
  type ExecutorFailureStage,
} from "@/lib/transcription/safeExecutorError";
import { selectGeminiModel } from "@/lib/transcription/geminiModel";

import crypto from "node:crypto";

function constantTimeEqual(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (process.env.VERCEL_ENV === "production") {
    return NextResponse.json(
      { error: "Spike executor route is disabled in Production" },
      { status: 403 }
    );
  }

  const expectedSecret = process.env.SPIKE_SECRET;
  if (!expectedSecret) {
    return NextResponse.json(
      { error: "Server misconfiguration: SPIKE_SECRET is not configured" },
      { status: 500 }
    );
  }

  const authHeader = req.headers.get("authorization") || "";
  const spikeSecretHeader = req.headers.get("x-spike-secret") || "";

  const providedSecret = spikeSecretHeader || authHeader.replace(/^Bearer\s+/i, "");
  if (!providedSecret || !constantTimeEqual(providedSecret, expectedSecret)) {
    return NextResponse.json(
      { error: "Unauthorized: Missing or invalid SPIKE_SECRET" },
      { status: 401 }
    );
  }

  let body: { jobId?: string; forceFailure?: boolean };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { jobId, forceFailure } = body;
  if (!jobId) {
    return NextResponse.json({ error: "Missing jobId" }, { status: 400 });
  }

  const totalT0 = performance.now();
  const supabase = createAdminClient();
  let stage: ExecutorFailureStage = "claim";

  const workerId = `executor-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const { data: claimedJob, error: claimErr } = await supabase
    .from("transcription_jobs")
    .update({
      status: "processing",
      started_at: new Date().toISOString(),
      lease_owner: workerId,
      lease_expiry: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      attempt_count: 1,
    })
    .eq("id", jobId)
    .in("status", ["reserved", "uploading", "queued"])
    .select("audio_path, project_id, created_at, owner_id, expected_audio_bytes")
    .single();

  if (claimErr || !claimedJob) {
    return NextResponse.json(
      safeExecutorError(
        "EXECUTOR_JOB_CLAIM_FAILED",
        claimErr ?? new Error("Job was not ready to claim"),
        {
          stage,
          upstreamStatus: extractNumericUpstreamStatus(claimErr),
        }
      ),
      { status: 409 }
    );
  }

  if (forceFailure) {
    await supabase
      .from("transcription_jobs")
      .update({
        status: "failed",
        error_code: "FORCED_SPIKE_FAILURE",
        updated_at: new Date().toISOString(),
      })
      .eq("id", jobId);

    return NextResponse.json(
      { error: "Forced failure simulated successfully" },
      { status: 500 }
    );
  }

  try {
    stage = "download";
    const downloadT0 = performance.now();
    const { data: audioBlob, error: downloadErr } = await supabase.storage
      .from("transcription-audio")
      .download(claimedJob.audio_path);

    if (downloadErr) throw downloadErr;
    if (!audioBlob) throw new Error("Storage download returned no file");
    const downloadMs = Math.round(performance.now() - downloadT0);

    const arrayBuf = await audioBlob.arrayBuffer();
    const audioBuffer = Buffer.from(arrayBuf);
    const audioBase64 = audioBuffer.toString("base64");

    stage = "gemini";
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error("Missing GEMINI_API_KEY environment variable");
    }

    const ai = new GoogleGenAI({ apiKey });
    const geminiModel = selectGeminiModel(process.env.GEMINI_MODEL);
    const geminiT0 = performance.now();

    const geminiRes = await ai.models.generateContent({
      model: geminiModel,
      contents: [
        {
          role: "user",
          parts: [
            {
              inlineData: {
                mimeType: "audio/wav",
                data: audioBase64,
              },
            },
            {
              text: "Transcribe this audio exactly as spoken (Sinhala in Sinhala script, English words in English). Return ONLY a JSON array [{\"start\":0.0,\"end\":2.5,\"text\":\"...\"}] in seconds, 1-2 short sentences per item. Return raw JSON without markdown code fences.",
            },
          ],
        },
      ],
      config: {
        thinkingConfig: {
          thinkingLevel: ThinkingLevel.LOW,
        },
      },
    });

    const geminiMs = Math.round(performance.now() - geminiT0);

    stage = "parse";
    const parseT0 = performance.now();
    let rawText = geminiRes.text || "[]";
    rawText = rawText.trim();
    if (rawText.startsWith("```")) {
      rawText = rawText.replace(/^```[a-z]*\n?/i, "").replace(/```$/i, "").trim();
    }

    let parsedCaptions: Array<{ start: number; end: number; text: string }> = [];
    try {
      const parsed = JSON.parse(rawText);
      if (Array.isArray(parsed)) {
        parsedCaptions = parsed;
      } else if (parsed && typeof parsed === "object") {
        const candidate = (parsed as any).captions || (parsed as any).segments || (parsed as any).transcript;
        if (Array.isArray(candidate)) {
          parsedCaptions = candidate;
        } else {
          parsedCaptions = [{ start: 0, end: 1, text: rawText }];
        }
      } else {
        parsedCaptions = [{ start: 0, end: 1, text: String(parsed) }];
      }
    } catch {
      parsedCaptions = [{ start: 0, end: 1, text: rawText }];
    }
    const parseMs = Math.round(performance.now() - parseT0);

    stage = "db_write";
    const dbT0 = performance.now();
    const completedAt = new Date().toISOString();

    await supabase
      .from("projects")
      .update({
        caption_document: { captions: parsedCaptions },
        updated_at: completedAt,
      })
      .eq("id", claimedJob.project_id);

    await supabase
      .from("transcription_jobs")
      .update({
        status: "completed",
        completed_at: completedAt,
        updated_at: completedAt,
      })
      .eq("id", jobId);

    const usageDate = claimedJob.created_at.split("T")[0];
    const { data: currentUsage } = await supabase
      .from("user_usage_daily")
      .select("reserved_count, reserved_audio_bytes, completed_count, completed_audio_bytes")
      .eq("user_id", claimedJob.owner_id)
      .eq("usage_date", usageDate)
      .single();

    if (currentUsage) {
      await supabase
        .from("user_usage_daily")
        .update({
          reserved_count: Math.max(0, (currentUsage.reserved_count || 1) - 1),
          reserved_audio_bytes: Math.max(
            0,
            (currentUsage.reserved_audio_bytes || claimedJob.expected_audio_bytes) - claimedJob.expected_audio_bytes
          ),
          completed_count: (currentUsage.completed_count || 0) + 1,
          completed_audio_bytes: (currentUsage.completed_audio_bytes || 0) + claimedJob.expected_audio_bytes,
          updated_at: completedAt,
        })
        .eq("user_id", claimedJob.owner_id)
        .eq("usage_date", usageDate);
    }

    await supabase.storage.from("transcription-audio").remove([claimedJob.audio_path]);
    const dbWriteMs = Math.round(performance.now() - dbT0);

    const totalMs = Math.round(performance.now() - totalT0);

    return NextResponse.json({
      success: true,
      jobId,
      stats: {
        model: geminiModel,
        downloadMs,
        geminiMs,
        parseMs,
        dbWriteMs,
        totalMs,
      },
      captionsCount: parsedCaptions.length,
    });
  } catch (err: unknown) {
    await supabase
      .from("transcription_jobs")
      .update({
        status: "failed",
        error_code: "EXECUTION_ERROR",
        updated_at: new Date().toISOString(),
      })
      .eq("id", jobId);

    return NextResponse.json(
      safeExecutorError("EXECUTOR_EXECUTION_FAILED", err, {
        stage,
        upstreamStatus: extractNumericUpstreamStatus(err),
      }),
      { status: 500 }
    );
  }
}
