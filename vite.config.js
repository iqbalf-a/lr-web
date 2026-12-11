import { defineConfig, loadEnv } from "vite";
import tailwindcss from "@tailwindcss/vite";
import { lrWebPlugin } from "./server/vite-plugin.js";

// Catatan: @duckdb/node-api adalah native addon dan TIDAK boleh di-import (langsung maupun
// tidak langsung) dari file ini — esbuild crash saat memuat config. server/routes/analysis.js
// meng-import modul DuckDB secara lazy pada request pertama.
export default defineConfig(({ mode }) => {
  // Inject .env vars into process.env so server-side handlers can read them
  const env = loadEnv(mode, process.cwd(), "");
  Object.assign(process.env, env);
  return {
    plugins: [tailwindcss(), lrWebPlugin()],
    server: {
      // Default hanya localhost. Isi HOST=0.0.0.0 di .env bila dev server perlu diakses dari jaringan.
      host: process.env.HOST || "127.0.0.1",
      port: 8787,
      // Hasil run, Save, dan cache DuckDB tidak boleh memicu reload. File .wal yang dikunci
      // DuckDB juga bikin watcher crash EBUSY di Windows.
      watch: {
        ignored: [
          "**/.cache/**", "**/samples/**", "**/node_modules/**", "**/profiles.json", "**/projects.json",
          "**/.loadrunner-cache/**", "**/.loadrunner-uploads/**",
        ],
      },
    },
    test: {
      environment: "node",
      include: ["server/**/*.test.js", "src/**/*.test.js"],
      // Import dingin + banyak proses anak paralel kadang melewati 5 detik.
      testTimeout: 20000,
      hookTimeout: 20000,
    },
  };
});
