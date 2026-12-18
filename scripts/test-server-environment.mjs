import { fileURLToPath } from "node:url";
import { AUTH_STUB_PUBLISHABLE_KEY, AUTH_STUB_URL } from "../tests/support/supabase-auth-stub.mjs";

/**
 * @param {NodeJS.ProcessEnv} parent
 * @param {{ newUi?: boolean, stubServiceKey?: boolean }} options explicit opt-ins, never inherited.
 *   newUi: false serves the classic UI. stubServiceKey adds an obviously fake key the local
 *   Supabase stub accepts, which the new Projects page needs to load project progress.
 * @returns {NodeJS.ProcessEnv & { NODE_ENV: "production" }}
 */
export function productionTestEnvironment(parent = process.env, options = {}) {
  const environment = {};
  // Process-launch essentials only. Never inherit NODE_OPTIONS, provider keys,
  // public app settings, live-test opt-ins or monitoring credentials.
  for (const name of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "WINDIR", "ComSpec", "COMSPEC", "PATHEXT", "TEMP", "TMP", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "HOME", "NUMBER_OF_PROCESSORS"]) {
    if (parent[name] !== undefined) environment[name] = parent[name];
  }
  return {
    ...environment,
    NODE_ENV: "production",
    CSP_MODE: "enforced",
    PLAYWRIGHT_TEST: "1",
    ...(options.newUi === false ? { NEW_UI_ENABLED: "false" } : {}),
    ...(options.stubServiceKey ? { SUPABASE_SERVICE_ROLE_KEY: "eyStubServiceKey" } : {}),
    NEXT_TELEMETRY_DISABLED: "1",
    NEXT_PUBLIC_SUPABASE_URL: AUTH_STUB_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: AUTH_STUB_PUBLISHABLE_KEY,
    // NODE_OPTIONS treats backslashes as escapes inside quoted arguments.
    NODE_OPTIONS: `--require="${fileURLToPath(new URL("./no-env-files.cjs", import.meta.url)).replaceAll("\\", "/")}"`,
  };
}
