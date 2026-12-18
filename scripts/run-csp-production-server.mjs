import { spawn, spawnSync } from "node:child_process";
import { startSupabaseAuthStub } from "../tests/support/supabase-auth-stub.mjs";
import { productionTestEnvironment } from "./test-server-environment.mjs";

const authServer = await startSupabaseAuthStub();
// NEW_UI_ENABLED=false in the launching environment serves the classic UI (see playwright.production.classic.config.ts).
const environment = productionTestEnvironment(process.env, {
  newUi: !["false", "0"].includes((process.env.NEW_UI_ENABLED ?? "").trim().toLowerCase()),
  stubServiceKey: true,
});

const build = spawnSync(process.execPath, ["node_modules/next/dist/bin/next", "build"], {
  env: environment,
  stdio: "inherit",
});

if (build.error) {
  authServer.close();
  throw build.error;
}

if (build.status !== 0) {
  authServer.close();
  process.exit(build.status ?? 1);
}

const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--port", "3100"], {
  env: environment,
  stdio: "inherit",
});

const stopServer = (signal) => {
  authServer.close();
  if (!server.killed) server.kill(signal);
};

process.on("SIGINT", () => stopServer("SIGINT"));
process.on("SIGTERM", () => stopServer("SIGTERM"));

server.on("error", (error) => {
  authServer.close();
  throw error;
});

server.on("exit", (code) => {
  authServer.close();
  process.exit(code ?? 0);
});
