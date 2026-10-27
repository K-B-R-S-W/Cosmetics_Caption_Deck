export type ProviderFailureDiagnostics = Readonly<{
  providerStatus?: number;
  providerAttempts: number;
  fallbackTried: boolean;
}>;

// Only bounded numbers and a boolean may cross log/response/report boundaries.
export function readProviderFailureDiagnostics(value: unknown): ProviderFailureDiagnostics | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (!Number.isInteger(record.providerAttempts) || (record.providerAttempts as number) < 1
    || (record.providerAttempts as number) > 4 || typeof record.fallbackTried !== "boolean") return undefined;
  const status = record.providerStatus;
  return {
    ...(typeof status === "number" && Number.isInteger(status) && status >= 100 && status <= 599 ? { providerStatus: status } : {}),
    providerAttempts: record.providerAttempts as number,
    fallbackTried: record.fallbackTried,
  };
}
