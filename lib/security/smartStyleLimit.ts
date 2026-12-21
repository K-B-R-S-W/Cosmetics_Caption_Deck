/** A soft per-person limit on Gemini calls from the Smart Styles tools, held in this server's memory. */
const WINDOW_MS = 10 * 60_000;
const MAX_PER_WINDOW = 12;
const recent = new Map<string, number[]>();

export function allowSmartStyleCall(userId: string, now = Date.now()): boolean {
  const times = (recent.get(userId) ?? []).filter((time) => now - time < WINDOW_MS);
  if (times.length >= MAX_PER_WINDOW) { recent.set(userId, times); return false; }
  recent.set(userId, [...times, now]);
  return true;
}

export function resetSmartStyleLimitForTests(): void { recent.clear(); }
