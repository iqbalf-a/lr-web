// src/vugen/projects.js — daftar project VuGen (diatur admin) untuk sisi klien: cache daftar,
// project terpilih (diingat per browser), dan breadcrumb "project / channel / script" dari path.
// Dipakai libraryPicker (Browse), halaman awal, dan chip project di toolbar.
// Author: Moh. Iqbal Firman Ardiansyah
import { fetchProjects } from "./api.js";

const SELECTED_KEY = "lr-web:vugen-project";

/** @type {{ projects: {name:string, root:string}[], defaultProject: string|null }} */
let config = { projects: [], defaultProject: null };

/** Ambil ulang daftar project dari server (admin bisa mengubahnya kapan saja). */
export async function loadProjects() {
  config = await fetchProjects();
  return config;
}

export const cachedProjects = () => config;

/** Project yang dipilih user di Browse / halaman awal; jatuh ke default bila tidak ada lagi. */
export function selectedProject() {
  const saved = localStorage.getItem(SELECTED_KEY) ?? "";
  return config.projects.some((p) => p.name === saved) ? saved : (config.defaultProject ?? "");
}

export function selectProject(name) {
  localStorage.setItem(SELECTED_KEY, name);
}

const norm = (value) => value.replace(/\\/g, "/").replace(/\/+$/, "");

/**
 * Pecah path folder script jadi breadcrumb. Bila path ada di dalam root sebuah project:
 * `{ project: "kopra", parts: ["KOPRA", "BP_Transfer"] }`; kalau tidak: project null dan parts
 * berisi 2 segmen terakhir path.
 *
 * @param {string} scriptPath
 * @returns {{ project: string|null, parts: string[] }}
 */
export function breadcrumbFor(scriptPath) {
  const target = norm(scriptPath);
  const lower = target.toLowerCase();
  let best = null;
  for (const project of config.projects) {
    const root = norm(project.root);
    if (!root) continue;
    if (lower.startsWith(`${root.toLowerCase()}/`) && (!best || root.length > best.root.length)) best = { name: project.name, root };
  }
  if (best) return { project: best.name, parts: target.slice(best.root.length + 1).split("/").filter(Boolean) };
  return { project: null, parts: target.split("/").filter(Boolean).slice(-2) };
}
