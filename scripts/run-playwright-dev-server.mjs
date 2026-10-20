import { spawn } from "node:child_process";
import {
  AUTH_STUB_PUBLISHABLE_KEY,
  AUTH_STUB_URL,
  startSupabaseAuthStub,
} from "../tests/support/supabase-auth-stub.mjs";

const authServer = await startSupabaseAuthStub();
const environment = {
  ...process.env,
  PLAYWRIGHT_TEST: "1",
  NEXT_PUBLIC_SUPABASE_URL: AUTH_STUB_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: AUTH_STUB_PUBLISHABLE_KEY,
};
const nextServer = spawn("npm run dev", {
  env: environment,
  shell: true,
  stdio: "inherit",
});

function stop(signal) {
  authServer.close();
  if (!nextServer.killed) nextServer.kill(signal);
}

process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));
nextServer.on("error", (error) => {
  throw error;
});
nextServer.on("exit", (code) => {
  authServer.close();
  process.exit(code ?? 0);
});
