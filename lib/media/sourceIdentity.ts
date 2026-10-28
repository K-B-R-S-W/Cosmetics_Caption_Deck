import type { SourceFingerprintV1 } from "./sourceFingerprint";

export type SourceIdentity = SourceFingerprintV1;
export const SOURCE_IDENTITY_BYTES = 4096;
export const SOURCE_IDENTITY_KEYS = [
  "version", "size", "lastModified", "duration", "width", "height",
  "rotation", "videoCodec", "audioCodec", "sampleSha256",
] as const;
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER;
const integer = (v: unknown): v is number => finite(v) && Number.isSafeInteger(v);
const codec = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9._-]{1,128}$/.test(v);

/** Shape validation only: client-supplied identity is not proof of ownership/content. */
export function decodeSourceIdentity(value: unknown): SourceIdentity | null {
  if (value === null) return null;
  if (!object(value) || Object.keys(value).sort().join() !== [...SOURCE_IDENTITY_KEYS].sort().join() ||
    value.version !== "v1" || !integer(value.size) || value.size < 0 ||
    !integer(value.lastModified) || value.lastModified < 0 ||
    !finite(value.duration) || value.duration <= 0 ||
    !integer(value.width) || value.width <= 0 || value.width > 100000 ||
    !integer(value.height) || value.height <= 0 || value.height > 100000 ||
    ![0,90,180,270].includes(value.rotation as number) ||
    !codec(value.videoCodec) || !codec(value.audioCodec) ||
    typeof value.sampleSha256 !== "string" || !/^[0-9a-f]{64}$/.test(value.sampleSha256) ||
    new TextEncoder().encode(JSON.stringify(value)).byteLength > SOURCE_IDENTITY_BYTES) {
    throw new TypeError("Invalid source identity");
  }
  return value as SourceIdentity;
}

/** Future versions stay unknown; malformed current identities fail closed. */
export function decodeSavedSourceIdentity(value: unknown): SourceIdentity | null {
  if (value == null || (object(value) && value.version !== "v1")) return null;
  return decodeSourceIdentity(value);
}
export type IdentitySummary = {
  duration?: number; width?: number; height?: number; container?: string; fileName?: string;
};
export type SourceComparison = "unusable" | "mismatch" | "exact" | "probable" | "unknown";
export const sourceDurationTolerance = (duration: number) => Math.max(0.05, Math.min(0.25, duration * 0.001));
const closeDuration = (a: number, b: number) => Math.abs(a-b) <= sourceDurationTolerance(a) + Number.EPSILON * Math.max(a,b) * 4;

/** "exact" means sampled equivalence, not a full-file/adversarial guarantee. */
export function compareSourceIdentity(
  saved: unknown,
  candidate: unknown,
  savedSummary: IdentitySummary = {},
  pickedSummary: IdentitySummary = {},
  usable = true,
): SourceComparison {
  let picked: SourceIdentity | null;
  try { picked = decodeSourceIdentity(candidate); } catch { return "unusable"; }
  if (!usable || !picked) return "unusable";
  let original: SourceIdentity | null;
  try { original = decodeSavedSourceIdentity(saved); } catch { return "unknown"; }
  if (original) {
    return original.size === picked.size && original.sampleSha256 === picked.sampleSha256 &&
      closeDuration(original.duration,picked.duration) && original.width === picked.width &&
      original.height === picked.height && original.rotation === picked.rotation &&
      original.videoCodec === picked.videoCodec && original.audioCodec === picked.audioCodec
      ? "exact" : "mismatch";
  }
  if (finite(savedSummary.duration) && savedSummary.duration > 0 &&
      integer(savedSummary.width) && savedSummary.width > 0 &&
      integer(savedSummary.height) && savedSummary.height > 0 &&
      closeDuration(savedSummary.duration,picked.duration) &&
      savedSummary.width === picked.width && savedSummary.height === picked.height &&
      (!savedSummary.container || savedSummary.container === pickedSummary.container)) return "probable";
  return "unknown";
}
