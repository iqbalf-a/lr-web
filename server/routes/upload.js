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
import { getCache } from "./analysis.js";

export function handleProgressRoute(_req, res, url) {
  sendJson(res, 200, readProgress(url.searchParams.get("token") ?? ""));
}

export function handleUploadRoute(req, res, url) {
  return handleUpload(req, res, url);
}

export async function handleLoadRoute(req, res, url) {
  // Membaca path sembarang di mesin server: hanya admin. Profile lain memakai upload ZIP.
  if (req.profile !== "admin") return sendError(res, 403, "Load dari path server hanya untuk admin. Upload ZIP result.");
  const resultPath = url.searchParams.get("path");
  if (!resultPath) return sendError(res, 400, "Parameter path wajib diisi.");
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
