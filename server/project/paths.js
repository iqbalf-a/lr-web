/**
 * Keamanan path + lokasi cache.
 *
 * Aturan plan §4.1: folder script bersifat read-only kecuali aksi Save.
 * Aturan §4.2: semua artefak ditulis ke `.cache/<hash-path-script>/` di luar
 * folder script.
 */

import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Error yang membawa status HTTP. */
export class HttpError extends Error {
  /**
   * @param {number} status
   * @param {string} message
   */
  constructor(status, message) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

/** Root cache. Bisa dioverride lewat env untuk pengujian. */
export function cacheRoot() {
  const override = process.env.VUGEN_CACHE_DIR;
  return override ? path.resolve(override) : path.resolve(process.cwd(), ".cache");
}

/** Hash 16 hex dari path folder script (dinormalisasi, case-insensitive di Windows). */
export function cacheKeyFor(scriptDir) {
  const normalized = path.resolve(scriptDir).replace(/\\/g, "/").toLowerCase();
  return createHash("sha256").update(normalized).digest("hex").slice(0, 16);
}

export function cacheDirFor(scriptDir) {
  return path.join(cacheRoot(), cacheKeyFor(scriptDir));
}

/** Direktori run per-profile: `.cache/<hash>/profiles/<profile>` */
export function runCacheDirFor(scriptDir, profile = "_") {
  return path.join(cacheDirFor(scriptDir), "profiles", profile);
}

/** Ubah pemisah path Windows jadi `/` agar konsisten di API dan cache. */
export function toPosix(value) {
  return value.split(path.sep).join("/");
}

function isInside(parent, child) {
  return child === parent || child.startsWith(parent + path.sep);
}

/**
 * Validasi folder script. Kembalikan realpath-nya.
 *
 * @param {unknown} input
 * @returns {Promise<string>}
 */
export async function resolveScriptDir(input) {
  if (typeof input !== "string" || input.trim() === "") {
    throw new HttpError(400, "Parameter 'path' is required.");
  }
  const absolute = path.resolve(input.trim());
  let stats;
  try {
    stats = await fs.stat(absolute);
  } catch {
    throw new HttpError(400, `Folder not found: ${absolute}`);
  }
  if (!stats.isDirectory()) throw new HttpError(400, `Not a folder: ${absolute}`);
  const real = await fs.realpath(absolute);
  assertAllowedScriptDir(real);
  return real;
}

// Seperti isInside, tapi tidak peka huruf besar/kecil di Windows dan menerima root drive ("D:\\").
function within(parent, child) {
  const fold = (value) => (process.platform === "win32" ? value.toLowerCase() : value);
  const p = fold(parent);
  const c = fold(child);
  return c === p || c.startsWith(p.endsWith(path.sep) ? p : p + path.sep);
}

// Folder aplikasi lr-web sendiri. Membuka folder ini (atau induknya) sebagai folder script
// berarti Save/Add Action bisa menimpa kode server, jadi ditolak. Diambil dari lokasi modul ini dan,
// sebagai cadangan, dari folder kerja server (server memang dijalankan dari folder aplikasi); saat
// `npm run dev` modul server ikut dibundel bersama vite.config.js.
const MODULE_FILE = fileURLToPath(import.meta.url);
const APP_DIRS = [...new Set([
  process.cwd(),
  MODULE_FILE.endsWith(path.join("server", "project", "paths.js")) ? path.resolve(path.dirname(MODULE_FILE), "..", "..") : null,
].filter(Boolean).map((dir) => path.resolve(dir)))];
// Di dalam folder aplikasi hanya contoh skrip dan fixture test yang boleh dibuka.
const APP_SCRIPT_DIRS = APP_DIRS.flatMap((dir) => [path.join(dir, "samples"), path.join(dir, "server", "test", "__fixtures__")]);

/**
 * Folder yang boleh dibuka sebagai folder script, dari env `LR_WEB_SCRIPT_ROOTS`
 * (dipisah `;`) ditambah `VUGEN_SCRIPT_LIBRARY` dan root project di `VUGEN_PROJECTS`.
 * Kosong = semua folder boleh. Hanya dari env: project yang disimpan admin di projects.json
 * harus berada di dalam folder ini (lihat server/projects/store.js), bukan memperluasnya.
 * @returns {string[]}
 */
export function allowedScriptRoots() {
  const roots = (process.env.LR_WEB_SCRIPT_ROOTS ?? "").split(";");
  if (process.env.VUGEN_SCRIPT_LIBRARY) roots.push(process.env.VUGEN_SCRIPT_LIBRARY);
  for (const entry of (process.env.VUGEN_PROJECTS ?? "").split(";")) {
    const at = entry.indexOf("=");
    if (at > 0) roots.push(entry.slice(at + 1));
  }
  return roots.map((root) => root.trim()).filter(Boolean).map((root) => path.resolve(root));
}

/**
 * @param {string} dir realpath folder script
 */
export function assertAllowedScriptDir(dir) {
  const isAppScriptDir = APP_SCRIPT_DIRS.some((allowed) => within(allowed, dir));
  if (APP_DIRS.some((app) => within(dir, app) || (within(app, dir) && !isAppScriptDir))) {
    throw new HttpError(403, "The LR Web application folder can't be opened as a script folder.");
  }
  const roots = allowedScriptRoots();
  if (roots.length && !isAppScriptDir && !roots.some((root) => within(root, dir))) {
    throw new HttpError(403, `Folder is outside the allowed script roots (LR_WEB_SCRIPT_ROOTS / VUGEN_PROJECTS in .env): ${dir}`);
  }
}

/**
 * Resolve file relatif di dalam folder script.
 * Menolak path absolut, `..`, dan symlink yang keluar dari folder script.
 *
 * @param {string} scriptDir realpath folder script
 * @param {unknown} relativePath
 * @returns {Promise<{ absolute: string, relative: string, stats: import("node:fs").Stats }>}
 */
export async function resolveScriptFile(scriptDir, relativePath) {
  if (typeof relativePath !== "string" || relativePath.trim() === "") {
    throw new HttpError(400, "Parameter 'file' is required.");
  }
  const relative = relativePath.trim();
  if (path.isAbsolute(relative)) {
    throw new HttpError(400, "File path must be relative to the script folder.");
  }

  const candidate = path.resolve(scriptDir, relative);
  if (!isInside(scriptDir, candidate)) {
    throw new HttpError(400, "Access outside the script folder is not allowed.");
  }

  let real;
  try {
    real = await fs.realpath(candidate);
  } catch {
    throw new HttpError(404, `File not found: ${relative}`);
  }
  if (!isInside(scriptDir, real)) {
    throw new HttpError(400, "Access outside the script folder is not allowed (symlink).");
  }

  const stats = await fs.stat(real);
  if (!stats.isFile()) throw new HttpError(400, `Not a file: ${relative}`);

  return { absolute: real, relative: toPosix(path.relative(scriptDir, real)), stats };
}
