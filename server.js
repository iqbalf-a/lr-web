/**
 * server.js — server production LR Web (tanpa Vite): `npm run build && npm start`.
 *
 * /api/* diteruskan ke route table yang sama dengan dev server (server/routes/index.js,
 * yang menerima path penuh `/api/...` lewat normalizePath). Sisanya file statis dari dist/,
 * dengan fallback ke index.html karena frontend memakai hash router.
 *
 * File di dist/assets/ namanya mengandung hash, jadi di-cache browser selamanya (immutable);
 * index.html selalu dicek ulang supaya versi baru langsung terpakai setelah deploy. Teks
 * (JS/CSS/HTML/SVG) dikirim ter-gzip bila browser mendukung; hasil kompresi disimpan di memori.
 *
 * Author: Moh. Iqbal Firman Ardiansyah
 */

import "./server/load-env.js";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { readFile, stat } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { join, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { apiRouter } from "./server/routes/index.js";
import { killAllRuns } from "./server/runs/registry.js";
import { allowedScriptRoots } from "./server/project/paths.js";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const DIST = join(__dirname, "dist");
const PORT = Number(process.env.PORT) || 8787;
// Default 0.0.0.0: bisa dibuka dari komputer lain lewat IP server (http://<ip-server>:8787).
// Isi HOST=127.0.0.1 di .env bila hanya boleh diakses dari mesin server sendiri.
const HOST = process.env.HOST || "0.0.0.0";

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

const COMPRESSIBLE = new Set([".html", ".js", ".css", ".svg", ".json"]);
/** @type {Map<string, { mtimeMs: number, raw: Buffer, gzip: Buffer | null, etag: string }>} */
const fileCache = new Map();

async function loadFile(filePath) {
  const info = await stat(filePath);
  if (!info.isFile()) return null;
  const cached = fileCache.get(filePath);
  if (cached && cached.mtimeMs === info.mtimeMs) return cached;
  const raw = await readFile(filePath);
  const gzip = COMPRESSIBLE.has(extname(filePath)) && raw.length > 1024 ? gzipSync(raw) : null;
  const entry = { mtimeMs: info.mtimeMs, raw, gzip, etag: `"${Math.round(info.mtimeMs).toString(36)}-${raw.length.toString(36)}"` };
  fileCache.set(filePath, entry);
  return entry;
}

async function serveStatic(req, res, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    decoded = "/";
  }
  let filePath = resolve(join(DIST, decoded === "/" ? "index.html" : decoded));
  if (!filePath.startsWith(DIST + sep)) filePath = join(DIST, "index.html");

  let file = await loadFile(filePath).catch(() => null);
  if (!file) {
    // Path berekstensi (aset hilang, misalnya hash lama setelah deploy) dijawab 404; mengirim
    // index.html di sini membuat browser gagal memuat script dengan error MIME yang membingungkan.
    if (extname(decoded)) {
      res.statusCode = 404;
      res.end("Not found");
      return;
    }
    filePath = join(DIST, "index.html");
    file = await loadFile(filePath).catch(() => null);
    if (!file) {
      res.statusCode = 500;
      res.end("dist/index.html tidak ditemukan. Jalankan: npm run build");
      return;
    }
  }

  const isHashedAsset = filePath.startsWith(join(DIST, "assets") + sep);
  res.setHeader("Content-Type", MIME[extname(filePath)] ?? "application/octet-stream");
  res.setHeader("Cache-Control", isHashedAsset ? "public, max-age=31536000, immutable" : "no-cache");
  res.setHeader("Vary", "Accept-Encoding");
  res.setHeader("ETag", file.etag);
  if (req.headers["if-none-match"] === file.etag) {
    res.statusCode = 304;
    res.end();
    return;
  }
  const acceptsGzip = /\bgzip\b/.test(String(req.headers["accept-encoding"] ?? ""));
  const body = file.gzip && acceptsGzip ? file.gzip : file.raw;
  if (body === file.gzip) res.setHeader("Content-Encoding", "gzip");
  res.setHeader("Content-Length", body.length);
  res.statusCode = 200;
  res.end(req.method === "HEAD" ? undefined : body);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    apiRouter(req, res);
    return;
  }
  await serveStatic(req, res, url.pathname);
});

// SSE run VuGen dan ingest DuckDB bisa berjalan lama.
server.requestTimeout = 0;
server.listen(PORT, HOST, () => {
  // Tampilkan alamat yang bisa dibuka user: localhost + IP tiap kartu jaringan (IPv4).
  const all = HOST === "0.0.0.0" || HOST === "::";
  const ips = all
    ? Object.values(networkInterfaces()).flat().filter((n) => n && n.family === "IPv4" && !n.internal).map((n) => n.address)
    : [];
  const urls = all ? ["localhost", ...ips] : [HOST];
  console.log(`LR Web berjalan di:\n${urls.map((h) => `  http://${h}:${PORT}`).join("\n")}`);
  if (!allowedScriptRoots().length) {
    console.warn("WARNING: LR_WEB_SCRIPT_ROOTS / VUGEN_PROJECTS is not set in .env, so VuGen can open and edit any folder on this server.");
  }
});

// Tidak boleh ada child process run yang yatim saat server berhenti.
process.once("exit", killAllRuns);
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    killAllRuns();
    process.exit(0);
  });
}
