/**
 * src/components/libraryPicker.js — Picker 2-level: Channel → Script BP, per project.
 * Muncul sebagai popover di bawah tombol Browse. Project diatur admin (lihat
 * server/projects/store.js); pilihan terakhir diingat per browser, awalnya project default.
 */

import { fetchLibraryChannels, fetchLibraryScripts, fetchProjects } from "../api.js";
import { escapeHtml } from "../../shared/html.js";

/** @type {HTMLElement|null} */
let panel = null;
/** @type {((scriptPath: string) => void)|null} */
let onPickCallback = null;
/** @type {Array<{name:string,path:string}>} */
let currentScripts = [];
/** @type {string[]} */
let currentChannels = [];
/** @type {Array<{name:string,root:string}>} */
let projects = [];
const PROJECT_KEY = "lr-web:vugen-project";
/** @type {string} */
let currentProject = localStorage.getItem(PROJECT_KEY) ?? "";

function close() {
  if (panel) panel.hidden = true;
}

function getSearchInput() {
  return panel?.querySelector("#libSearch");
}

function renderLoading() {
  const list = panel?.querySelector("#libList");
  if (list) list.innerHTML = `<div class="px-4 py-3 text-[12px] text-muted">Loading…</div>`;
}

function renderError(msg) {
  const list = panel?.querySelector("#libList");
  if (list) list.innerHTML = `<div class="px-4 py-3 text-[12px] text-danger">${escapeHtml(msg)}</div>`;
}

function applyChannelFilter(query) {
  const list = panel?.querySelector("#libList");
  if (!list) return;
  const q = query.toLowerCase();
  const filtered = q ? currentChannels.filter((ch) => ch.toLowerCase().includes(q)) : currentChannels;
  list.innerHTML = filtered.length === 0
    ? `<div class="px-4 py-3 text-[12px] text-dim">No channels match.</div>`
    : filtered.map((ch) => `
        <div class="lib-channel cursor-pointer px-4 py-2 font-mono text-[12px] text-fg-soft hover:bg-hover hover:text-fg"
             data-channel="${escapeHtml(ch)}">
          ${escapeHtml(ch)}
        </div>
      `).join("");

  list.querySelectorAll(".lib-channel").forEach((el) => {
    el.addEventListener("click", () => showScripts(el.dataset.channel));
  });
}

function applyScriptFilter(query) {
  const list = panel?.querySelector("#libList");
  if (!list) return;
  const q = query.toLowerCase();
  const filtered = q ? currentScripts.filter((s) => s.name.toLowerCase().includes(q)) : currentScripts;
  const emptyMsg = currentScripts.length === 0 ? "No scripts available in this channel." : "No scripts match your filter.";
  list.innerHTML = filtered.length === 0
    ? `<div class="px-4 py-3 text-[12px] text-dim">${emptyMsg}</div>`
    : filtered.map(({ name, path }) => `
        <div class="lib-item cursor-pointer px-4 py-2 font-mono text-[12px] text-fg-soft hover:bg-hover hover:text-fg"
             data-path="${escapeHtml(path)}">
          ${escapeHtml(name)}
        </div>
      `).join("");

  list.querySelectorAll(".lib-item").forEach((el) => {
    el.addEventListener("click", () => {
      close();
      onPickCallback?.(el.dataset.path);
    });
  });
}

function buildShell({ headerHtml, onSearch }) {
  panel.innerHTML = `
    <div id="libHeader" class="border-b border-line">${headerHtml}</div>
    <div class="px-3 py-2 border-b border-hover">
      <input id="libSearch" type="text" placeholder="Search…" autocomplete="off" spellcheck="false"
        class="h-7 w-full rounded-[3px] border border-line bg-page px-2.5 font-mono text-[12px] text-fg
               outline-none placeholder:text-line-hover focus:border-accent" />
    </div>
    <div id="libList" class="max-h-[420px] overflow-y-auto py-1"></div>
  `;
  const input = panel.querySelector("#libSearch");
  input.addEventListener("input", () => onSearch(input.value));
  // focus search on render
  requestAnimationFrame(() => input.focus());
}

async function showScripts(channel) {
  buildShell({
    headerHtml: `
      <div class="flex items-center gap-2 px-3 py-2">
        <button id="libBackBtn" class="shrink-0 text-[11px] text-muted hover:text-fg">← Channels</button>
        <span class="truncate font-mono text-[12px] text-muted">${escapeHtml(currentProject)} /</span>
        <span class="truncate font-mono text-[12px] font-semibold text-accent">${escapeHtml(channel)}</span>
      </div>`,
    onSearch: applyScriptFilter,
  });

  panel.querySelector("#libBackBtn")?.addEventListener("click", () => showChannels());

  renderLoading();
  try {
    const { scripts } = await fetchLibraryScripts(channel, currentProject);
    currentScripts = scripts;
    applyScriptFilter(getSearchInput()?.value ?? "");
  } catch (err) {
    renderError(err.message);
  }
}

// Header daftar channel: pilihan project (bila lebih dari satu) dan folder root-nya.
function projectHeaderHtml() {
  const root = projects.find((p) => p.name === currentProject)?.root ?? "";
  const label = "font-mono text-[10px] uppercase tracking-[0.08em] text-muted";
  const picker = projects.length > 1
    ? `<select id="libProject" aria-label="Project"
         class="h-6 rounded-[3px] border border-line bg-page px-1.5 font-mono text-[12px] text-fg outline-none focus:border-accent">
         ${projects.map((p) => `<option value="${escapeHtml(p.name)}" ${p.name === currentProject ? "selected" : ""}>${escapeHtml(p.name)}</option>`).join("")}
       </select>`
    : `<span class="font-mono text-[12px] font-semibold text-accent">${escapeHtml(currentProject)}</span>`;
  return `
    <div class="flex items-center gap-2 px-3 py-2">
      <span class="${label}">Project</span>
      ${picker}
      <span class="min-w-0 flex-1 truncate text-right font-mono text-[11px] text-dim" title="${escapeHtml(root)}">${escapeHtml(root)}</span>
    </div>`;
}

async function showChannels() {
  try {
    const config = await fetchProjects();
    projects = config.projects;
    if (!projects.some((p) => p.name === currentProject)) currentProject = config.defaultProject ?? "";
  } catch (err) {
    projects = [];
    currentProject = "";
    buildShell({ headerHtml: "", onSearch: applyChannelFilter });
    renderError(err.message);
    return;
  }

  buildShell({
    headerHtml: currentProject ? projectHeaderHtml() : "",
    onSearch: applyChannelFilter,
  });
  panel.querySelector("#libProject")?.addEventListener("change", (e) => {
    currentProject = e.target.value;
    localStorage.setItem(PROJECT_KEY, currentProject);
    showChannels();
  });

  if (!currentProject) {
    renderError("No VuGen project is configured yet. An admin can add one from the profile screen (Admin).");
    return;
  }

  renderLoading();
  try {
    const { channels } = await fetchLibraryChannels(currentProject);
    currentChannels = channels;
    applyChannelFilter(getSearchInput()?.value ?? "");
  } catch (err) {
    renderError(err.message);
  }
}

/**
 * @param {HTMLElement} anchor
 * @param {(scriptPath: string) => void} onPick
 */
export function toggleLibraryPicker(anchor, onPick) {
  if (!panel) {
    panel = document.createElement("div");
    panel.id = "libraryPickerPanel";
    panel.className = [
      "absolute z-50 mt-1 w-[560px] rounded-[4px]",
      "border border-line-strong bg-surface",
      "shadow-[0_12px_32px_rgba(0,0,0,0.5)]",
    ].join(" ");
    panel.hidden = true;
    document.body.appendChild(panel);

    document.addEventListener("pointerdown", (e) => {
      if (!panel.hidden && !panel.contains(e.target) && e.target !== anchor) close();
    }, { capture: true });
  }

  if (!panel.hidden) {
    close();
    return;
  }

  onPickCallback = onPick;

  const rect = anchor.getBoundingClientRect();
  panel.style.top = `${rect.bottom + window.scrollY + 4}px`;
  panel.style.left = `${rect.left + window.scrollX}px`;
  panel.hidden = false;

  showChannels();
}
