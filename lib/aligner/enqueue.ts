import "server-only";

import { createHash } from "node:crypto";

import { createAdminClient } from "@/lib/supabase/admin";

import type { AlignmentWordSnapshot } from "./snapshot";

export type AlignmentEnqueueResult = Readonly<{
  enqueued: boolean;
  shouldStart: boolean;
}>;

export type EnqueueAlignment = (input: Readonly<{
  jobId: string;
  wordSnapshot: readonly AlignmentWordSnapshot[];
  durationSeconds: number;
}>) => Promise<AlignmentEnqueueResult>;

type Rpc = (
  name: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: unknown }>;

export function createEnqueueAlignment(
  dependencies: Readonly<{ rpc?: Rpc }> = {},
): EnqueueAlignment {
  const rpc: Rpc = dependencies.rpc ?? (async (name, args) => {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc(name, args);
    return { data, error };
  });

  return async (input) => {
    const { data, error } = await rpc("enqueue_alignment_job", {
      p_job_id: input.jobId,
      p_word_snapshot: input.wordSnapshot,
      p_duration: input.durationSeconds,
    });
    if (error) throw new Error("ALIGNMENT_ENQUEUE_FAILED");
    const row = Array.isArray(data) ? data[0] : data;
    return {
      enqueued: row?.enqueued === true,
      shouldStart: row?.should_start === true,
    };
  };
}

export function hashAttemptToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
