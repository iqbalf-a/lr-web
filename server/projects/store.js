/**
 * server/projects/store.js — Daftar project VuGen yang dikelola admin.
 *
 * Satu project = nama + folder root. Folder root berisi subfolder "channel", dan tiap channel
 * berisi folder script (struktur yang sama dengan VUGEN_SCRIPT_LIBRARY). Satu project jadi
 * default: tombol Browse di VuGen membukanya lebih dulu.
 *
 * Sumber konfigurasi, berurutan:
 *   1. `projects.json` di folder aplikasi (ditulis admin lewat layar profile);
 *   2. env `VUGEN_PROJECTS` (`kopra=C:/document/script;mcm=D:/scripts/mcm`) dan
 *      `VUGEN_DEFAULT_PROJECT`;
 *   3. env lama `VUGEN_SCRIPT_LIBRARY` sebagai satu project bernama "default".
 *
 * Author: Moh. Iqbal Firman Ardiansyah
 */

import { promises as fs } from "node:fs";
import path from "node:path";
import { HttpError, assertAllowedScriptDir } from "../project/paths.js";

const PROJECTS_FILE = () => path.resolve(process.cwd(), "projects.json");
const NAME_RE = /^[a-z0-9_-]{2,32}$/;

/**
 * @typedef {{ name: string, root: string }} Project
 * @typedef {{ projects: Project[], defaultProject: string|null, source: "file"|"env"|"none" }} ProjectConfig
 */

/** Project dari env `VUGEN_PROJECTS` (dipisah `;`, tiap entri `nama=path`). */
export function envProjects() {
  /** @type {Project[]} */
  const projects = [];
  for (const entry of (process.env.VUGEN_PROJECTS ?? "").split(";")) {
    const at = entry.indexOf("=");
    if (at < 0) continue;
    const name = entry.slice(0, at).trim().toLowerCase();
    const root = entry.slice(at + 1).trim();
    if (NAME_RE.test(name) && root && !projects.some((p) => p.name === name)) projects.push({ name, root });
  }
  if (!projects.length && process.env.VUGEN_SCRIPT_LIBRARY?.trim()) {
    projects.push({ name: "default", root: process.env.VUGEN_SCRIPT_LIBRARY.trim() });
  }
  return projects;
}

/** Default yang valid: yang diminta bila ada di daftar, kalau tidak project pertama. */
function pickDefault(projects, wanted) {
  const name = typeof wanted === "string" ? wanted.trim().toLowerCase() : "";
  return projects.some((p) => p.name === name) ? name : (projects[0]?.name ?? null);
}

/** @returns {Promise<ProjectConfig>} */
export async function loadProjectConfig() {
  let raw = null;
  try {
    raw = JSON.parse(await fs.readFile(PROJECTS_FILE(), "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") console.warn(`[lr-web] projects.json can't be read, using .env instead: ${error.message}`);
  }
  if (raw && Array.isArray(raw.projects)) {
    const projects = raw.projects
      .filter((p) => p && typeof p.name === "string" && typeof p.root === "string")
      .map((p) => ({ name: p.name, root: p.root }));
    return { projects, defaultProject: pickDefault(projects, raw.defaultProject), source: "file" };
  }
  const projects = envProjects();
  return {
    projects,
    defaultProject: pickDefault(projects, process.env.VUGEN_DEFAULT_PROJECT),
    source: projects.length ? "env" : "none",
  };
}

/** Project berdasarkan nama; tanpa nama = project default. */
export async function findProject(name) {
  const config = await loadProjectConfig();
  const wanted = name ? String(name).trim().toLowerCase() : config.defaultProject;
  return config.projects.find((p) => p.name === wanted) ?? null;
}

/**
 * Validasi isi kiriman admin lalu kembalikan bentuk yang disimpan.
 * Folder root harus ada, bukan folder aplikasi, dan di dalam LR_WEB_SCRIPT_ROOTS bila diisi:
 * admin (yang hanya label) tidak boleh memperluas folder yang diizinkan operator server.
 *
 * @param {unknown} body
 */
export async function validateProjectConfig(body) {
  const list = /** @type {any} */ (body)?.projects;
  if (!Array.isArray(list)) throw new HttpError(400, "Field 'projects' must be a list.");
  /** @type {Project[]} */
  const projects = [];
  for (const item of list) {
    const name = typeof item?.name === "string" ? item.name.trim().toLowerCase() : "";
    const root = typeof item?.root === "string" ? item.root.trim() : "";
    if (!NAME_RE.test(name)) throw new HttpError(400, `Project name "${name}": 2–32 characters, lowercase letters/digits/dash/underscore.`);
    if (projects.some((p) => p.name === name)) throw new HttpError(400, `Project "${name}" is listed twice.`);
    if (!root) throw new HttpError(400, `Project "${name}": root folder is required.`);
    if (!path.isAbsolute(root)) throw new HttpError(400, `Project "${name}": root must be an absolute path, e.g. C:/document/script.`);
    let stats;
    try {
      stats = await fs.stat(root);
    } catch {
      throw new HttpError(400, `Project "${name}": folder not found on the server: ${root}`);
    }
    if (!stats.isDirectory()) throw new HttpError(400, `Project "${name}": not a folder: ${root}`);
    try {
      assertAllowedScriptDir(await fs.realpath(root));
    } catch (error) {
      throw new HttpError(error.status ?? 400, `Project "${name}": ${error.message}`);
    }
    projects.push({ name, root });
  }
  const wanted = /** @type {any} */ (body)?.defaultProject;
  if (wanted && !projects.some((p) => p.name === String(wanted).trim().toLowerCase())) {
    throw new HttpError(400, `Default project "${wanted}" is not in the list.`);
  }
  return { projects, defaultProject: pickDefault(projects, wanted) };
}

export async function saveProjectConfig(config) {
  await fs.writeFile(PROJECTS_FILE(), JSON.stringify(config, null, 2) + "\n", "utf8");
}

/** Hapus projects.json supaya konfigurasi kembali ke .env. */
export async function resetProjectConfig() {
  await fs.rm(PROJECTS_FILE(), { force: true });
}
