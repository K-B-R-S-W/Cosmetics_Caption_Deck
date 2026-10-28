import type { SourceProbeMetadata } from "./sourceProbe";

export const FINGERPRINT_SAMPLE_BYTES = 1024 * 1024;

type SampleLabel = "only" | "first" | "middle" | "last";

export type FingerprintSampleRange = Readonly<{
  label: SampleLabel;
  start: number;
  end: number;
}>;

export type SourceFingerprintV1 = Readonly<{
  version: "v1";
  size: number;
  lastModified: number;
  duration: number;
  width: number;
  height: number;
  rotation: SourceProbeMetadata["rotation"];
  videoCodec: string;
  audioCodec: string;
  sampleSha256: string;
}>;

export function fingerprintSampleRanges(size: number): readonly FingerprintSampleRange[] {
  if (!Number.isSafeInteger(size) || size < 0) {
    throw new TypeError("File size must be a non-negative safe integer.");
  }
  if (size <= FINGERPRINT_SAMPLE_BYTES) {
    return [{ label: "only", start: 0, end: size }];
  }

  const middleStart = Math.floor((size - FINGERPRINT_SAMPLE_BYTES) / 2);
  return [
    { label: "first", start: 0, end: FINGERPRINT_SAMPLE_BYTES },
    {
      label: "middle",
      start: middleStart,
      end: middleStart + FINGERPRINT_SAMPLE_BYTES,
    },
    {
      label: "last",
      start: size - FINGERPRINT_SAMPLE_BYTES,
      end: size,
    },
  ];
}

function encodeLabel(range: FingerprintSampleRange): Uint8Array {
  return new TextEncoder().encode(
    `${range.label}:${range.start}:${range.end - range.start}\n`,
  );
}

function concatenate(parts: readonly Uint8Array[]): Uint8Array {
  const length = parts.reduce((total, part) => total + part.byteLength, 0);
  const joined = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.byteLength;
  }
  return joined;
}

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (value) =>
    value.toString(16).padStart(2, "0")
  ).join("");
}

export async function createSourceFingerprint(
  file: File,
  metadata: SourceProbeMetadata,
  digest: (
    algorithm: AlgorithmIdentifier,
    data: BufferSource,
  ) => Promise<ArrayBuffer> = (algorithm, data) =>
    crypto.subtle.digest(algorithm, data),
): Promise<SourceFingerprintV1> {
  if (!metadata.videoCodec || !metadata.audioCodec) {
    throw new TypeError("Accepted source metadata must include both codecs.");
  }

  const parts: Uint8Array[] = [];
  for (const range of fingerprintSampleRanges(file.size)) {
    parts.push(encodeLabel(range));
    parts.push(new Uint8Array(await file.slice(range.start, range.end).arrayBuffer()));
  }
  const samples = concatenate(parts);
  const sampleSha256 = toHex(
    await digest("SHA-256", samples.buffer as ArrayBuffer),
  );

  return {
    version: "v1",
    size: file.size,
    lastModified: file.lastModified,
    duration: Math.round(metadata.duration * 1000) / 1000,
    width: metadata.width,
    height: metadata.height,
    rotation: metadata.rotation,
    videoCodec: metadata.videoCodec,
    audioCodec: metadata.audioCodec,
    sampleSha256,
  };
}
