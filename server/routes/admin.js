/**
 * server/routes/admin.js — Status server untuk panel admin.
 *
 * Routes:
 *   GET  /api/admin/status            — versi, uptime, memori, disk, run aktif (admin only)
 *   POST /api/admin/runs/:id/stop     — hentikan run milik profile mana pun (admin only)
 *
 * Author: Moh. Iqbal Firman Ardiansyah
 */

import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { sendError, sendJson } from "../http-utils.js";
import { listCaches } from "../analysis/api-helpers.js";
import { allowedScriptRoots, cacheRoot } from "../project/paths.js";
import { loadProjectConfig } from "../projects/store.js";
import { listActiveRuns, stopRun } from "../runs/registry.js";

const STARTED_AT = Date.now();
// Batas jumlah entri yang dihitung per folder: cache sangat besar tetap dijawab cepat (hasilnya
// ditandai "approx").
const MAX_ENTRIES = 200_000;

/** Total ukuran file di dalam folder (rekursif, tidak mengikuti symlink). */
async function folderSize(dir) {
  let bytes = 0;
  let files = 0;
  let seen = 0;
  const stack = [dir];
  while (stack.length && seen < MAX_ENTRIES) {
    const current = stack.pop();
    let entries;
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (++seen > MAX_ENTRIES) break;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile()) {
        try {
          bytes += (await fs.stat(full)).size;
          files++;
        } catch {
          // File hilang di tengah hitungan (run selesai / cache dihapus): abaikan.
        }
      }
    }
  }
  return { path: dir, bytes, files, approx: seen >= MAX_ENTRIES };
}

async function diskOf(dir) {
  try {
    const stats = await fs.statfs(dir);
    return { totalBytes: stats.blocks * stats.bsize, freeBytes: stats.bavail * stats.bsize };
  } catch {
    return null;
  }
}

async function appVersion() {
  try {
    return JSON.parse(await fs.readFile(path.resolve(process.cwd(), "package.json"), "utf8")).version ?? null;
  } catch {
    return null;
  }
}

export async function handleAdminStatus(req, res) {
  if (req.profile !== "admin") return sendError(res, 403, "Only admin can view the server status.");
  const cwd = process.cwd();
  const [version, vugenCache, uploads, analysisCaches, disk, projects] = await Promise.all([
    appVersion(),
    folderSize(cacheRoot()),
    folderSize(path.join(cwd, ".loadrunner-uploads")),
    listCaches(),
    diskOf(cwd),
    loadProjectConfig(),
  ]);
  const memory = process.memoryUsage();
  sendJson(res, 200, {
    app: {
      version,
      node: process.version,
      platform: `${os.type()} ${os.release()} (${process.arch})`,
      hostname: os.hostname(),
      pid: process.pid,
      cwd,
      startedAt: STARTED_AT,
      uptimeSec: Math.round((Date.now() - STARTED_AT) / 1000),
      host: process.env.HOST || "0.0.0.0",
      port: Number(process.env.PORT) || 8787,
    },
    memory: { rssBytes: memory.rss, heapUsedBytes: memory.heapUsed, systemTotalBytes: os.totalmem(), systemFreeBytes: os.freemem() },
    cpu: { count: os.cpus().length, model: os.cpus()[0]?.model ?? "" },
    disk,
    storage: {
      vugenCache,
      analysisCache: {
        path: path.join(cwd, ".loadrunner-cache"),
        bytes: analysisCaches.reduce((sum, cache) => sum + (cache.bytes ?? 0), 0),
        files: analysisCaches.length,
        approx: false,
      },
      uploads,
    },
    scriptRoots: allowedScriptRoots(),
    projects: { count: projects.projects.length, defaultProject: projects.defaultProject, source: projects.source },
    runs: listActiveRuns(),
  });
}

export async function handleAdminRunStop(req, res, _url, { id }) {
  if (req.profile !== "admin") return sendError(res, 403, "Only admin can stop other users' runs.");
  if (!stopRun(id)) return sendError(res, 404, `Run ${id} not found or already finished.`);
  sendJson(res, 200, { ok: true });
}
