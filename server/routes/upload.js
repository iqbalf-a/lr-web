/**
 * server/routes/upload.js — upload ZIP result, load result dari path server, dan polling progres
 * (asal: lra-web).
 *
 * Routes:
 *   POST /api/upload?name=&progress=   — upload ZIP raw result, ingest ke DuckDB
 *   GET  /api/load?path=&progress=     — buka result dari folder di server (admin only)
 *   GET  /api/progress?token=          — progres ingest/query yang sedang berjalan
 *
 * Author: Moh. Iqbal Firman Ardiansyah
 */

import { sendError, sendJson } from "../http-utils.js";
import { readProgress, startProgress } from "../analysis/progress.js";
import { handleUpload } from "../analysis/upload.js";
import { pruneCaches } from "../analysis/api-helpers.js";
import { getCache } from "./analysis.js";

export function handleProgressRoute(_req, res, url) {
  sendJson(res, 200, readProgress(url.searchParams.get("token") ?? ""));
}

// Bersihkan cache lama saat server mulai (tidak saat test) dan setelah tiap upload.
if (!process.env.VITEST) setTimeout(() => pruneCaches().then(logPruned), 5000).unref();

function logPruned(keys) {
  if (keys.length) console.log(`[lr-web] Removed ${keys.length} old result cache(s): ${keys.join(", ")}`);
}

export async function handleUploadRoute(req, res, url) {
  try {
    return await handleUpload(req, res, url);
  } finally {
    pruneCaches().then(logPruned, () => {});
  }
}

export async function handleLoadRoute(req, res, url) {
  // Membaca path sembarang di mesin server: hanya admin. Profile lain memakai upload ZIP.
  if (req.profile !== "admin") return sendError(res, 403, "Loading from a server path is admin-only. Upload a result ZIP instead.");
  const resultPath = url.searchParams.get("path");
  if (!resultPath) return sendError(res, 400, "The path parameter is required.");
  const progress = startProgress(url.searchParams.get("progress") ?? "");
  try {
    const { openLoadRunnerCache } = await getCache();
    const cached = await openLoadRunnerCache(resultPath, { progress, profile: req.profile });
    progress.done();
    sendJson(res, 200, { session: cached.key, result: cached.result, cache: { rowCount: cached.rowCount } });
  } catch (error) {
    progress.fail(error instanceof Error ? error.message : String(error));
    throw error;
  }
}
