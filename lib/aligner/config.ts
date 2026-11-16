import "server-only";

const DEFAULT_START_TIMEOUT_MS = 2_000;
const DEFAULT_MAX_START_ATTEMPTS = 3;
const DEFAULT_LEASE_SECONDS = 900;
const DEFAULT_DEADLINE_SEC = 1_800;
const DEFAULT_RESTART_MIN_INTERVAL_SEC = 60;
const DEFAULT_MAX_AUDIO_SEC = 300;

export type AlignerConfig = Readonly<{
  sharedSecret: string;
  flyApiToken: string;
  flyApp: string;
  flyMachineId: string;
  startTimeoutMs: number;
  maxStartAttempts: number;
  leaseSeconds: number;
  deadlineSec: number;
  restartMinIntervalSec: number;
  maxAudioSec: number;
}>;

function positiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function value(name: string): string {
  return (process.env[name] ?? "").trim();
}

export function alignerEnabled(): boolean {
  return process.env.ALIGNER_ENABLED === "true";
}

export function alignerMaxAudioSec(): number {
  return positiveInt(value("ALIGNER_MAX_AUDIO_SEC"), DEFAULT_MAX_AUDIO_SEC);
}

/** Returns null when the flag is off or any required value is missing. */
export function alignerConfig(): AlignerConfig | null {
  if (!alignerEnabled()) return null;
  const sharedSecret = value("ALIGNER_SHARED_SECRET");
  const flyApiToken = value("FLY_API_TOKEN");
  const flyApp = value("FLY_ALIGNER_APP");
  const flyMachineId = value("FLY_ALIGNER_MACHINE_ID");
  if (!sharedSecret || !flyApiToken || !flyApp || !flyMachineId) return null;
  return {
    sharedSecret,
    flyApiToken,
    flyApp,
    flyMachineId,
    startTimeoutMs: positiveInt(value("ALIGNER_START_TIMEOUT_MS"), DEFAULT_START_TIMEOUT_MS),
    maxStartAttempts: positiveInt(value("ALIGNER_MAX_START_ATTEMPTS"), DEFAULT_MAX_START_ATTEMPTS),
    leaseSeconds: positiveInt(value("ALIGNER_LEASE_SECONDS"), DEFAULT_LEASE_SECONDS),
    deadlineSec: positiveInt(value("ALIGNER_ALIGNMENT_DEADLINE_SEC"), DEFAULT_DEADLINE_SEC),
    restartMinIntervalSec: positiveInt(
      value("ALIGNER_RESTART_MIN_INTERVAL_SEC"),
      DEFAULT_RESTART_MIN_INTERVAL_SEC,
    ),
    maxAudioSec: positiveInt(value("ALIGNER_MAX_AUDIO_SEC"), DEFAULT_MAX_AUDIO_SEC),
  };
}

export function alignerSharedSecret(): string | null {
  return alignerConfig()?.sharedSecret ?? null;
}
