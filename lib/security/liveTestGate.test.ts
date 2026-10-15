import { describe, expect, it } from "vitest";
import {
  assertLiveTestEnvironment,
  isExactOptIn,
  isLiveDatabaseTestEnabled,
  isPlatformSpikeTestEnabled,
  missingEnvironmentVariables,
} from "./liveTestGate";

describe("live test opt-in gate", () => {
  it.each([undefined, "", "0", "true", "yes", "01", " 1", "1 "])(
    "does not opt in for %s",
    (value) => {
      expect(isExactOptIn({ RUN_LIVE_DB_TESTS: value }, "RUN_LIVE_DB_TESTS")).toBe(false);
    },
  );

  it("accepts only the exact value 1", () => {
    expect(isLiveDatabaseTestEnabled({ RUN_LIVE_DB_TESTS: "1" })).toBe(true);
  });

  it("requires both flags for the paid deployed-platform spike", () => {
    expect(isPlatformSpikeTestEnabled({ RUN_PLATFORM_SPIKE: "1" })).toBe(false);
    expect(isPlatformSpikeTestEnabled({ RUN_LIVE_DB_TESTS: "1" })).toBe(false);
    expect(
      isPlatformSpikeTestEnabled({
        RUN_LIVE_DB_TESTS: "1",
        RUN_PLATFORM_SPIKE: "1",
      }),
    ).toBe(true);
  });

  it("reports variable names without their values", () => {
    const environment = {
      PRESENT: "sensitive-present-value",
      PLACEHOLDER: "your-project-placeholder",
    };

    expect(
      missingEnvironmentVariables(environment, ["PRESENT", "PLACEHOLDER", "ABSENT"]),
    ).toEqual(["PLACEHOLDER", "ABSENT"]);
    expect(() =>
      assertLiveTestEnvironment(
        environment,
        ["PRESENT", "PLACEHOLDER", "ABSENT"],
        "Live suite",
      ),
    ).toThrow("PLACEHOLDER, ABSENT");

    try {
      assertLiveTestEnvironment(
        environment,
        ["PRESENT", "PLACEHOLDER", "ABSENT"],
        "Live suite",
      );
    } catch (error) {
      expect(String(error)).not.toContain("sensitive-present-value");
      expect(String(error)).not.toContain("your-project-placeholder");
    }
  });
});
