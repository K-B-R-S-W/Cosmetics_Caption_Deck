/** Server-side switch for the Plan 2 redesign. Off unless set to exactly "true". */
export function isNewUiEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.NEW_UI_ENABLED === "true";
}
