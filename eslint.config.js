import js from "@eslint/js";
import globals from "globals";

export default [
  {
    ignores: [
      "node_modules/**", "dist/**", ".cache/**", ".loadrunner-cache/**", ".loadrunner-uploads/**",
      "samples/**", "server/compiler/__fixtures__/**", "public/vendor/**",
    ],
  },
  js.configs.recommended,
  {
    files: ["**/*.js"],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: "module",
    },
  },
  {
    files: ["src/**/*.js"],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    // Chart.js UMD dimuat shell sebagai <script> sebelum mode Analysis jalan.
    files: ["src/analysis/**/*.js"],
    languageOptions: { globals: { Chart: "readonly" } },
  },
  {
    files: ["server/**/*.js", "server.js", "vite.config.js", "eslint.config.js"],
    languageOptions: { globals: { ...globals.node } },
  },
];
