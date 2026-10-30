import { CLIENT_SESSION_CAP, MAX_FINGERPRINTS, MONTHLY_BUDGET, SERVER_HOURLY_CAP, SERVER_WINDOW_MS, SINK_TIMEOUT_MS, type Category, type ErrorSource } from "./config";
import { sanitizeEvent, type SafeEvent } from "./schema";

export type Sink = (event: SafeEvent) => void | Promise<void>;
type Entry = { event: SafeEvent; started: number; repeats: number };
export function fingerprint(event: SafeEvent): string[] { return [event.code, event.stage, event.category, event.key_mode ?? "none"]; }
export class ErrorReporter {
  private entries = new Map<string, Entry>();
  private counts = new Map<Category, number>();
  private monthCounts = new Map<string, number>();
  private seenCodes = new Set<string>();
  private month = "";
  private hour = -1;
  private timer?: ReturnType<typeof setTimeout>;
  constructor(private mode: "client" | "server", private sink: Sink, private now = Date.now, private budget: Readonly<Record<string, number>> = MONTHLY_BUDGET) {}
  async report(source: ErrorSource, input: unknown): Promise<void> {
    try {
      const event = sanitizeEvent(source, input);
      const now = this.now();
      this.rollover(now);
      const key = fingerprint(event).join(":");
      const prior = this.entries.get(key);
      if (prior && (this.mode === "client" || now - prior.started < SERVER_WINDOW_MS)) { prior.repeats = Math.min(1_000_000, prior.repeats + 1); return; }
      if (prior) { this.entries.delete(key); await this.summary(prior); }
      if (this.entries.size >= MAX_FINGERPRINTS) {
        const oldest = this.entries.keys().next().value!;
        const entry = this.entries.get(oldest)!;
        this.entries.delete(oldest);
        await this.summary(entry);
      }
      this.entries.set(key, { event, started: now, repeats: 0 });
      await this.send(event);
      // Best effort only; serverless suspension/termination can lose summaries.
      if (this.mode === "server" && !this.timer) {
        this.timer = setTimeout(() => { this.timer = undefined; void this.flush(); }, SERVER_WINDOW_MS);
        this.timer.unref?.();
      }
    } catch { /* Reporting can never affect application control flow. */ }
  }
  private rollover(now: number) {
    const month = new Date(now).toISOString().slice(0, 7);
    if (month !== this.month) { this.month = month; this.monthCounts.clear(); this.seenCodes.clear(); }
    const hour = Math.floor(now / 3_600_000);
    if (this.mode === "server" && hour !== this.hour) { this.hour = hour; this.counts.clear(); }
  }
  private async send(event: SafeEvent) {
    this.rollover(this.now());
    const count = this.counts.get(event.category) ?? 0;
    if (count >= (this.mode === "client" ? CLIENT_SESSION_CAP : SERVER_HOURLY_CAP[event.category])) return;
    const codeKey = `${event.category}:${event.code}`;
    const firstCode = !this.seenCodes.has(codeKey);
    this.seenCodes.add(codeKey);
    const categoryBudget = event.category === "other" ? "reserve" : event.category;
    let budgetKey = categoryBudget;
    const spent = this.monthCounts.get(categoryBudget) ?? 0;
    if (spent >= (this.budget[categoryBudget] ?? 0)) {
      if (!firstCode && !event.repeatCount) return;
      // Reserve is for other and overflow; local estimates, including exceptions,
      // may exceed it. These exceptions do NOT guarantee a hard monthly ceiling.
      budgetKey = "reserve";
    }
    this.monthCounts.set(budgetKey, (this.monthCounts.get(budgetKey) ?? 0) + 1);
    this.counts.set(event.category, count + 1);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([Promise.resolve().then(() => this.sink(event)), new Promise<void>(resolve => { timer = setTimeout(resolve, SINK_TIMEOUT_MS); })]);
    } catch { /* Sink failures are deliberately silent; never recursive. */ }
    finally { clearTimeout(timer); }
  }
  private async summary(entry: Entry) { if (entry.repeats) await this.send({ ...entry.event, repeatCount: entry.repeats }); }
  async flush(): Promise<void> {
    // Close a window once. Subsequent flushes never resend its summary.
    const entries = [...this.entries.values()]; this.entries.clear();
    if (this.timer) { clearTimeout(this.timer); this.timer = undefined; }
    for (const entry of entries) await this.summary(entry);
  }
  dispose() { if (this.timer) clearTimeout(this.timer); this.timer = undefined; this.entries.clear(); }
}
