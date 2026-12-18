const OFF = new Set(["false", "0"]);

/**
 * Server-side switch for the Plan 2 redesign. On by default since the cutover.
 * Set NEW_UI_ENABLED=false to bring the classic UI back without a code change.
 */
export function isNewUiEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return !OFF.has((env.NEW_UI_ENABLED ?? "").trim().toLowerCase());
}
