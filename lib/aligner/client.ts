import {
  parseAlignmentStatus,
  type AlignmentState,
  type AlignmentStatus,
} from "./status";

export const ALIGNMENT_POLL_INTERVAL_MS = 3_000;
export const ALIGNMENT_NONE_RETRY_MS = 2_000;
export const ALIGNMENT_NONE_RETRIES = 3;
export const ALIGNMENT_MAX_POLL_MS = 35 * 60_000;

const TERMINAL: readonly AlignmentState[] = [
  "completed",
  "failed",
  "expired",
  "cancelled",
];

export async function fetchAlignmentStatus(
  jobId: string,
  dependencies: Readonly<{ fetch?: typeof fetch; signal?: AbortSignal }> = {},
): Promise<AlignmentStatus | null> {
  const request = dependencies.fetch ?? fetch;
  try {
    const response = await request(
      `/api/transcription/jobs/${encodeURIComponent(jobId)}/alignment`,
      { method: "GET", cache: "no-store", signal: dependencies.signal },
    );
    if (!response.ok) return null;
    return parseAlignmentStatus(await response.json());
  } catch {
    return null;
  }
}

type Sleep = (ms: number, signal?: AbortSignal) => Promise<void>;

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

export async function pollAlignmentStatus(
  jobId: string,
  options: Readonly<{
    onStatus?: (status: AlignmentStatus) => void;
    signal?: AbortSignal;
    fetch?: typeof fetch;
    sleep?: Sleep;
    now?: () => number;
  }> = {},
): Promise<AlignmentStatus | null> {
  const signal = options.signal;
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? Date.now;
  const startedAt = now();
  let noneAnswers = 0;
  let last: AlignmentStatus | null = null;

  while (!signal?.aborted) {
    const status = await fetchAlignmentStatus(jobId, {
      fetch: options.fetch,
      signal,
    });
    if (signal?.aborted) return last;
    if (!status) {
      noneAnswers += 1;
      if (noneAnswers > ALIGNMENT_NONE_RETRIES) return last;
      await sleep(ALIGNMENT_NONE_RETRY_MS, signal);
      continue;
    }

    last = status;
    options.onStatus?.(status);
    if (TERMINAL.includes(status.state)) return status;
    if (status.state === "none") {
      noneAnswers += 1;
      if (noneAnswers > ALIGNMENT_NONE_RETRIES) return status;
      await sleep(ALIGNMENT_NONE_RETRY_MS, signal);
      continue;
    }

    noneAnswers = 0;
    if (now() - startedAt >= ALIGNMENT_MAX_POLL_MS) return status;
    await sleep(ALIGNMENT_POLL_INTERVAL_MS, signal);
  }
  return last;
}
