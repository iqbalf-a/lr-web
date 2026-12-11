/**
 * Plugin Vite: mendaftarkan middleware /api dan mengelola siklus hidup
 * child process run (plan §4 aturan 8 — tidak boleh ada proses yatim).
 *
 * Author: Moh. Iqbal Firman Ardiansyah
 *
 * @typedef {import("vite").ViteDevServer} ViteDevServer
 */

import { apiRouter } from "./routes/index.js";
import { killAllRuns } from "./runs/registry.js";

/**
 * @param {ViteDevServer} server
 */
function attachApi(server) {
  // SSE run VuGen dan query/ingest DuckDB Analysis bisa jauh lebih lama dari default Node (5 menit).
  if (server.httpServer) server.httpServer.requestTimeout = 0;
  server.middlewares.use("/api", apiRouter);

  // Vite restart (perubahan vite.config.js) dan SIGINT menutup httpServer.
  server.httpServer?.once("close", () => {
    killAllRuns();
  });

  server.ws?.on?.("close", () => {
    killAllRuns();
  });
}

let exitHookInstalled = false;

function installExitHook() {
  if (exitHookInstalled) return;
  exitHookInstalled = true;
  process.once("exit", () => {
    killAllRuns();
  });
}

/** @returns {import("vite").Plugin} */
export function lrWebPlugin() {
  return {
    name: "lr-web-api",
    // Middleware hanya perlu hidup saat `npm run dev` (plan §3).
    apply: "serve",
    configureServer(server) {
      installExitHook();
      attachApi(server);
      server.config.logger.info("  ➜  LR Web API: /api/health");
    },
  };
}
