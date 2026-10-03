import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Ensure server components do not try to evaluate browser-only WebCodecs/Mediabunny
  serverExternalPackages: ["mediabunny"],
};

export default nextConfig;
