/**
 * server.js — server production LR Web (tanpa Vite): `npm run build && npm start`.
 *
 * /api/* diteruskan ke route table yang sama dengan dev server (server/routes/index.js,
 * yang menerima path penuh `/api/...` lewat normalizePath). Sisanya file statis dari dist/,
 * dengan fallback ke index.html karena frontend memakai hash router.
 *
 * Author: Moh. Iqbal Firman Ardiansyah
 */

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { apiRouter } from "./server/routes/index.js";
import { killAllRuns } from "./server/runs/registry.js";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const DIST = join(__dirname, "dist");
const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || "127.0.0.1";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
};

async function serveStatic(res, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    decoded = "/";
  }
  const safePath = decoded === "/" ? "index.html" : decoded;
  let filePath = resolve(join(DIST, safePath));
  if (!filePath.startsWith(DIST + sep)) filePath = join(DIST, "index.html");
  if (!existsSync(filePath)) filePath = join(DIST, "index.html");
  try {
    const data = await readFile(filePath);
    res.statusCode = 200;
    res.setHeader("Content-Type", MIME[extname(filePath)] ?? "application/octet-stream");
    res.end(data);
  } catch {
    res.statusCode = 404;
    res.end("Not found");
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    apiRouter(req, res);
    return;
  }
  await serveStatic(res, url.pathname);
});

// SSE run VuGen dan ingest DuckDB bisa berjalan lama.
server.requestTimeout = 0;
server.listen(PORT, HOST, () => {
  console.log(`LR Web berjalan di http://${HOST}:${PORT}`);
});

// Tidak boleh ada child process run yang yatim saat server berhenti.
process.once("exit", killAllRuns);
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    killAllRuns();
    process.exit(0);
  });
}
