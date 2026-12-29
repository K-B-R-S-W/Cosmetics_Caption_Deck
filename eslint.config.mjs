import nextConfig from "eslint-config-next";

const config = [
  ...nextConfig,
  {
    ignores: [
      ".next/**",
      "node_modules/**",
      "Test/**",
      "scratch/**",
      "coverage/**",
      "scripts/font-inventory/*.d.mts",
      // Library files copied from node_modules.
      "public/mediapipe/**",
    ],
  },
];

export default config;
