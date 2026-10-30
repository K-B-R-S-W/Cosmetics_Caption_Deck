// Local production-CSP test children must never read the workspace's env files.
const filename = require.resolve("@next/env");
const original = require(filename);
require.cache[filename].exports = {
  ...original,
  loadEnvConfig: () => ({ combinedEnv: process.env, parsedEnv: {}, loadedEnvFiles: [] }),
};
