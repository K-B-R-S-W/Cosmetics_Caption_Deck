import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Playwright screenshots must not capture Next's development-only badge.
  devIndicators: process.env.PLAYWRIGHT_TEST === "1" ? false : undefined,
  // Ensure server components do not try to evaluate browser-only WebCodecs/Mediabunny
  serverExternalPackages: ["mediabunny", "opentype.js"],
  outputFileTracingIncludes: {
    "/api/user-fonts": ["./node_modules/opentype.js/dist/opentype.js", "./node_modules/opentype.js/package.json"],
    "/api/user-fonts/**": ["./node_modules/opentype.js/dist/opentype.js", "./node_modules/opentype.js/package.json"],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ];
  },
};

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  telemetry: false,
  silent: true,
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN, deleteSourcemapsAfterUpload: true },
  webpack: { autoInstrumentServerFunctions: false, autoInstrumentMiddleware: false, autoInstrumentAppDirectory: false, automaticVercelMonitors: false },
});
