/**
 * server/routes/library.js — Library script per project (tombol Browse di VuGen) dan
 * konfigurasi project VuGen (admin).
 *
 * Routes:
 *   GET /api/projects                         — daftar project + default (semua profile)
 *   PUT /api/projects                         — simpan daftar project ke projects.json (admin only)
 *   DELETE /api/projects                      — hapus projects.json, kembali ke .env (admin only)
 *   GET /api/library?project=kopra            — daftar channel (subfolder root project)
 *   GET /api/library?project=kopra&channel=X  — daftar script di channel
 *   Tanpa `project` = project default.
 */

import { promises as fs } from "node:fs";
import path from "node:path";
import { readJsonBody, sendError, sendJson } from "../http-utils.js";
import {
  findProject, loadProjectConfig, resetProjectConfig, saveProjectConfig, validateProjectConfig,
} from "../projects/store.js";

/** Cek apakah folder berisi setidaknya satu .c file (= script VuGen) */
async function isScriptDir(dirPath) {
  try {
    const entries = await fs.readdir(dirPath);
    return entries.some((f) => f.endsWith(".c"));
  } catch {
    return false;
  }
}

/** Project dari query `project` (atau default); kirim error dan kembalikan null bila tidak ada. */
async function projectFor(res, url) {
  const name = url.searchParams.get("project");
  const project = await findProject(name);
  if (project) return project;
  if (name) sendError(res, 404, `Project "${name}" not found. Ask an admin to add it.`);
  else sendError(res, 503, "No VuGen project is configured. Sign in as admin to add one, or set VUGEN_PROJECTS in .env.");
  return null;
}

/** GET /api/library — daftar channel (subfolder di root project) */
export async function getLibraryChannels(_req, res, url) {
  const project = await projectFor(res, url);
  if (!project) return;
  try {
    const entries = await fs.readdir(project.root, { withFileTypes: true });
    const channels = entries
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
    sendJson(res, 200, { project: project.name, root: project.root, channels });
  } catch (err) {
    sendError(res, 500, `Failed to read project "${project.name}" (${project.root}): ${err.message}`);
  }
}

/** GET /api/library?channel=MCM — daftar script BP dalam channel */
export async function getLibraryScripts(_req, res, url) {
  const project = await projectFor(res, url);
  if (!project) return;
  const channel = url.searchParams.get("channel");
  if (!channel) {
    sendError(res, 400, "Parameter 'channel' is required");
    return;
  }
  // Channel hanya nama satu subfolder: tolak "..", pemisah path, dan path absolut.
  if (channel === "." || channel === ".." || /[\\/]/.test(channel) || path.isAbsolute(channel)) {
    sendError(res, 400, `Invalid channel name: ${channel}`);
    return;
  }
  const channelPath = path.join(project.root, channel);
  try {
    const entries = await fs.readdir(channelPath, { withFileTypes: true });
    const dirs = entries.filter((e) => e.isDirectory() && e.name.toLowerCase() !== "backup");
    const checked = await Promise.all(
      dirs.map(async (e) => {
        const full = path.join(channelPath, e.name);
        const valid = await isScriptDir(full);
        return valid ? { name: e.name, path: full } : null;
      }),
    );
    const scripts = checked.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
    sendJson(res, 200, { project: project.name, channel, scripts });
  } catch (err) {
    sendError(res, 500, `Failed to read channel "${channel}": ${err.message}`);
  }
}

export async function handleProjectsGet(_req, res) {
  sendJson(res, 200, await loadProjectConfig());
}

export async function handleProjectsPut(req, res) {
  if (req.profile !== "admin") return sendError(res, 403, "Only admin can change VuGen projects.");
  const config = await validateProjectConfig(await readJsonBody(req));
  await saveProjectConfig(config);
  sendJson(res, 200, await loadProjectConfig());
}

export async function handleProjectsDelete(req, res) {
  if (req.profile !== "admin") return sendError(res, 403, "Only admin can change VuGen projects.");
  await resetProjectConfig();
  sendJson(res, 200, await loadProjectConfig());
}
