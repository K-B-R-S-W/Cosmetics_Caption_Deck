/**
 * A soft per-person limit on Gemini calls from the Smart Styles tools. Shared by every server
 * through the database when its table is there; otherwise held in this server's memory.
 */
const WINDOW_MS = 10 * 60_000;
const MAX_PER_WINDOW = 12;
const recent = new Map<string, number[]>();

export function allowInMemory(userId: string, now = Date.now()): boolean {
  const times = (recent.get(userId) ?? []).filter((time) => now - time < WINDOW_MS);
  if (times.length >= MAX_PER_WINDOW) { recent.set(userId, times); return false; }
  recent.set(userId, [...times, now]);
  return true;
}

/** Asks the database; null when it cannot answer, so the memory limit is used instead. */
export type SharedTake = (userId: string, max: number, windowSeconds: number) => Promise<boolean | null>;

/** After the database says the limit table is missing, it is not asked again for a while. */
const RETRY_SHARED_MS = 5 * 60_000;
let sharedMissingUntil = 0;

const databaseTake: SharedTake = async (userId, max, windowSeconds) => {
  if (process.env.NODE_ENV === "test" || Date.now() < sharedMissingUntil) return null;
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const { data, error } = await createAdminClient().rpc("take_smart_style_call", { p_owner: userId, p_max: max, p_window: windowSeconds });
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883" || error.code === "42P01") sharedMissingUntil = Date.now() + RETRY_SHARED_MS;
    return null;
  }
  return typeof data === "boolean" ? data : null;
};

export async function allowSmartStyleCall(userId: string, take: SharedTake = databaseTake): Promise<boolean> {
  const shared = await take(userId, MAX_PER_WINDOW, WINDOW_MS / 1000).catch(() => null);
  return shared ?? allowInMemory(userId);
}

export function resetSmartStyleLimitForTests(): void { recent.clear(); sharedMissingUntil = 0; }
