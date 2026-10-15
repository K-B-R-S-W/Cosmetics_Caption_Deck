import { spawn, spawnSync } from "node:child_process";
import {
  AUTH_STUB_PUBLISHABLE_KEY,
  AUTH_STUB_URL,
  startSupabaseAuthStub,
} from "../tests/support/supabase-auth-stub.mjs";

const authServer = await startSupabaseAuthStub();
const environment = {
  ...process.env,
  NODE_ENV: "production",
  NEXT_PUBLIC_SUPABASE_URL: AUTH_STUB_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: AUTH_STUB_PUBLISHABLE_KEY,
};

delete environment.VERCEL_ENV;

const build = spawnSync("npm run build", {
  env: environment,
  shell: true,
  stdio: "inherit",
});

if (build.error) {
  throw build.error;
}

if (build.status !== 0) {
  process.exit(build.status ?? 1);
}

const server = spawn("npm run start -- --port 3100", {
  env: environment,
  shell: true,
  stdio: "inherit",
});

const stopServer = (signal) => {
  authServer.close();
  if (!server.killed) server.kill(signal);
};

process.on("SIGINT", () => stopServer("SIGINT"));
process.on("SIGTERM", () => stopServer("SIGTERM"));

server.on("error", (error) => {
  throw error;
});

server.on("exit", (code) => {
  authServer.close();
  process.exit(code ?? 0);
});
