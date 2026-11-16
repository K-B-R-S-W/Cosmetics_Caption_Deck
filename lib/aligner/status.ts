export type AlignmentState =
  | "none"
  | "queued"
  | "aligning"
  | "completed"
  | "failed"
  | "expired"
  | "cancelled";

export type AlignedWordResult = Readonly<{
  id: string;
  start: number;
  end: number;
}>;

export type AlignmentStatus = Readonly<{
  state: AlignmentState;
  words?: readonly AlignedWordResult[];
  restartDue?: boolean;
}>;

const STATES: readonly AlignmentState[] = [
  "none",
  "queued",
  "aligning",
  "completed",
  "failed",
  "expired",
  "cancelled",
];

export function parseAlignmentStatus(value: unknown): AlignmentStatus | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.state !== "string" || !STATES.includes(record.state as AlignmentState)) {
    return null;
  }
  const state = record.state as AlignmentState;
  if (state !== "completed") {
    return { state };
  }
  if (!Array.isArray(record.words)) return null;
  const words: AlignedWordResult[] = [];
  for (const item of record.words) {
    if (!item || typeof item !== "object") return null;
    const word = item as Record<string, unknown>;
    if (
      typeof word.id !== "string" ||
      typeof word.start !== "number" ||
      typeof word.end !== "number" ||
      !Number.isFinite(word.start) ||
      !Number.isFinite(word.end)
    ) {
      return null;
    }
    words.push({ id: word.id, start: word.start, end: word.end });
  }
  return { state, words };
}
