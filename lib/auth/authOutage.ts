/**
 * Whether a sign-in check failed because the sign-in service could not answer (offline, too busy,
 * broken), as opposed to answering that this person is not signed in.
 */
export function isAuthOutage(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { name, status } = error as { name?: unknown; status?: unknown };
  return name === "AuthRetryableFetchError" || (typeof status === "number" && (status === 0 || status === 429 || status >= 500));
}
