import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Playwright screenshots must not capture Next's development-only badge.
  devIndicators: process.env.PLAYWRIGHT_TEST === "1" ? false : undefined,
  // Ensure server components do not try to evaluate browser-only WebCodecs/Mediabunny
  serverExternalPackages: ["mediabunny"],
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

export default nextConfig;
