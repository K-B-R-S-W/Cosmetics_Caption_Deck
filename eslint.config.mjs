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
    ],
  },
];

export default config;
