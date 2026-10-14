export const LIVE_DB_TEST_FLAG = "RUN_LIVE_DB_TESTS";
export const PLATFORM_SPIKE_TEST_FLAG = "RUN_PLATFORM_SPIKE";

export type Environment = Readonly<Record<string, string | undefined>>;

export function isExactOptIn(
  environment: Environment,
  variableName: string,
): boolean {
  return environment[variableName] === "1";
}

export function isLiveDatabaseTestEnabled(environment: Environment): boolean {
  return isExactOptIn(environment, LIVE_DB_TEST_FLAG);
}

export function isPlatformSpikeTestEnabled(environment: Environment): boolean {
  return (
    isLiveDatabaseTestEnabled(environment) &&
    isExactOptIn(environment, PLATFORM_SPIKE_TEST_FLAG)
  );
}

export function missingEnvironmentVariables(
  environment: Environment,
  requiredNames: readonly string[],
): string[] {
  return requiredNames.filter((name) => {
    const value = environment[name];
    return !value || value.includes("your-project") || value.includes("your-supabase");
  });
}

export function assertLiveTestEnvironment(
  environment: Environment,
  requiredNames: readonly string[],
  suiteName: string,
): void {
  const missing = missingEnvironmentVariables(environment, requiredNames);
  if (missing.length === 0) return;

  throw new Error(
    `${suiteName} is opted in, but required environment variables are missing: ${missing.join(", ")}.`,
  );
}
