import { afterEach, describe, expect, it, vi } from "vitest";

import { alignerConfig, alignerEnabled, alignerMaxAudioSec } from "./config";

const names = [
  "ALIGNER_ENABLED",
  "ALIGNER_SHARED_SECRET",
  "FLY_API_TOKEN",
  "FLY_ALIGNER_APP",
  "FLY_ALIGNER_MACHINE_ID",
  "ALIGNER_START_TIMEOUT_MS",
  "ALIGNER_MAX_START_ATTEMPTS",
  "ALIGNER_LEASE_SECONDS",
  "ALIGNER_ALIGNMENT_DEADLINE_SEC",
  "ALIGNER_RESTART_MIN_INTERVAL_SEC",
  "ALIGNER_MAX_AUDIO_SEC",
] as const;

afterEach(() => {
  for (const name of names) vi.unstubAllEnvs();
});

function setAll(values: Partial<Record<(typeof names)[number], string>> = {}) {
  for (const name of names) vi.stubEnv(name, "");
  vi.stubEnv("ALIGNER_ENABLED", "true");
  vi.stubEnv("ALIGNER_SHARED_SECRET", "test-secret");
  vi.stubEnv("FLY_API_TOKEN", "test-token");
  vi.stubEnv("FLY_ALIGNER_APP", "caption-deck-aligner");
  vi.stubEnv("FLY_ALIGNER_MACHINE_ID", "machine-1");
  for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value);
}

describe("aligner config", () => {
  it("is enabled only for the exact true string", () => {
    vi.stubEnv("ALIGNER_ENABLED", "TRUE");
    expect(alignerEnabled()).toBe(false);
    vi.stubEnv("ALIGNER_ENABLED", "1");
    expect(alignerEnabled()).toBe(false);
    vi.stubEnv("ALIGNER_ENABLED", "true");
    expect(alignerEnabled()).toBe(true);
  });

  it("returns defaults", () => {
    setAll();
    expect(alignerConfig()).toEqual({
      sharedSecret: "test-secret",
      flyApiToken: "test-token",
      flyApp: "caption-deck-aligner",
      flyMachineId: "machine-1",
      startTimeoutMs: 8_000,
      maxStartAttempts: 3,
      leaseSeconds: 900,
      deadlineSec: 1_800,
      restartMinIntervalSec: 60,
      maxAudioSec: 300,
    });
  });

  it("disables the feature when a required value is missing", () => {
    for (const name of [
      "ALIGNER_SHARED_SECRET",
      "FLY_API_TOKEN",
      "FLY_ALIGNER_APP",
      "FLY_ALIGNER_MACHINE_ID",
    ] as const) {
      setAll();
      vi.stubEnv(name, "");
      expect(alignerConfig()).toBeNull();
    }
  });

  it("disables the feature when the flag is off", () => {
    setAll();
    vi.stubEnv("ALIGNER_ENABLED", "false");
    expect(alignerConfig()).toBeNull();
  });

  it("uses positive overrides and ignores invalid numbers", () => {
    setAll({
      ALIGNER_START_TIMEOUT_MS: "500",
      ALIGNER_MAX_START_ATTEMPTS: "4",
      ALIGNER_MAX_AUDIO_SEC: "240",
    });
    const config = alignerConfig();
    expect(config?.startTimeoutMs).toBe(500);
    expect(config?.maxStartAttempts).toBe(4);
    expect(config?.maxAudioSec).toBe(240);

    setAll({ ALIGNER_MAX_AUDIO_SEC: "0" });
    expect(alignerMaxAudioSec()).toBe(300);
    expect(alignerConfig()?.maxAudioSec).toBe(300);
  });
});
