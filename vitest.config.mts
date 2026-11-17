import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["**/*.test.ts", "**/*.test.tsx"],
    exclude: ["node_modules", "Test", "scratch", ".next"],
    testTimeout: 30000,
    hookTimeout: 30000,
    // The rangeTiming performance test asserts a machine-speed ceiling. Running
    // test files in parallel lets it compete for CPU and fail intermittently, so
    // serialize files to keep that measurement isolated. The threshold is unchanged.
    fileParallelism: false,
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./"),
      "server-only": path.resolve(import.meta.dirname, "./node_modules/server-only/empty.js"),
    },
  },
});
