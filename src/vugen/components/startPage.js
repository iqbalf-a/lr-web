// src/vugen/components/startPage.js — halaman awal VuGen saat belum ada script yang dibuka:
// script terakhir dibuka (per browser) dan isi project terpilih (channel -> script).
// Menutupi area editor; hilang begitu sebuah folder script terbuka.
// Author: Moh. Iqbal Firman Ardiansyah
import { fetchLibraryChannels, fetchLibraryScripts } from "../api.js";
import { escapeHtml } from "../../shared/html.js";
import { breadcrumbFor, loadProjects, selectProject, selectedProject } from "../projects.js";
import { readRecent } from "./runToolbar.js";

const CARD = "flex min-h-0 flex-col overflow-hidden rounded-[4px] border border-line bg-surface";
const CARD_HEAD = "flex min-h-9 items-center gap-2 border-b border-line px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.08em] text-muted";
const ROW = "flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left font-mono text-[12px] text-fg-soft hover:bg-hover hover:text-fg";
const NOTE = "px-3 py-3 text-[12px] text-dim";

/**
 * @param {HTMLElement} host elemen penutup area editor
 * @param {{ onOpen: (path: string) => void }} options
 */
export function createStartPage(host, { onOpen }) {
  /** Channel yang sedang dibuka di kartu project; null = daftar channel. */
  let channel = null;
  /** @type {{name: string, path?: string}[]} */
  let items = [];
  let visible = false;

  host.innerHTML = `
    <div class="h-full overflow-auto @container">
      <div class="mx-auto flex max-w-[860px] flex-col px-6 py-10">
        <div class="text-[18px] font-semibold text-fg">Open a script</div>
        <p class="mt-1 text-[12px] text-muted">Type a script folder path in the bar above, or pick one below.</p>
        <div class="mt-6 grid gap-4 @[44rem]:grid-cols-2">
          <section class="${CARD}" aria-label="Recently opened">
            <div class="${CARD_HEAD}">Recently opened</div>
            <div data-recent class="max-h-[420px] overflow-auto py-1"></div>
          </section>
          <section class="${CARD}" aria-label="Project scripts">
            <div data-project-head class="${CARD_HEAD}">Project</div>
            <div class="border-b border-hover px-3 py-2">
              <input data-filter type="text" placeholder="Filter…" autocomplete="off" spellcheck="false"
                class="h-7 w-full rounded-[3px] border border-line bg-page px-2.5 font-mono text-[12px] text-fg outline-none placeholder:text-line-hover focus:border-accent">
            </div>
            <div data-crumb class="hidden border-b border-hover px-3 py-1.5"></div>
            <div data-list class="max-h-[360px] overflow-auto py-1"></div>
          </section>
        </div>
      </div>
    </div>`;

  const $ = (selector) => host.querySelector(selector);
  const filterInput = $("[data-filter]");

  function renderRecent() {
    const recent = readRecent();
    $("[data-recent]").innerHTML = recent.length
      ? recent.map((path) => {
        const crumb = breadcrumbFor(path);
        const label = [crumb.project, ...crumb.parts].filter(Boolean).join(" / ");
        return `<button type="button" data-open="${escapeHtml(path)}" class="${ROW} flex-col items-start! gap-0!" title="${escapeHtml(path)}">
            <span class="max-w-full truncate text-fg">${escapeHtml(label)}</span>
            <span class="max-w-full truncate text-[11px] text-dim">${escapeHtml(path)}</span>
          </button>`;
      }).join("")
      : `<div class="${NOTE}">Nothing opened yet in this browser.</div>`;
  }

  function renderList() {
    const query = filterInput.value.trim().toLowerCase();
    const shown = query ? items.filter((item) => item.name.toLowerCase().includes(query)) : items;
    const empty = items.length ? "Nothing matches the filter." : channel ? "No scripts in this channel." : "This project has no channel folders.";
    $("[data-list]").innerHTML = shown.length
      ? shown.map((item) => item.path
        ? `<button type="button" data-open="${escapeHtml(item.path)}" class="${ROW}" title="${escapeHtml(item.path)}">${escapeHtml(item.name)}</button>`
        : `<button type="button" data-channel="${escapeHtml(item.name)}" class="${ROW}"><span class="flex-1 truncate">${escapeHtml(item.name)}</span><span class="text-dim">›</span></button>`).join("")
      : `<div class="${NOTE}">${empty}</div>`;
  }

  const showNote = (message, danger = false) => {
    $("[data-list]").innerHTML = `<div class="${NOTE} ${danger ? "text-danger" : ""}">${escapeHtml(message)}</div>`;
  };

  async function loadList() {
    const project = selectedProject();
    const crumb = $("[data-crumb]");
    crumb.classList.toggle("hidden", !channel);
    crumb.innerHTML = channel
      ? `<button type="button" data-back class="cursor-pointer text-[11px] text-muted hover:text-fg">← Channels</button>
         <span class="ml-1 font-mono text-[12px] text-accent">${escapeHtml(channel)}</span>`
      : "";
    filterInput.placeholder = channel ? "Filter scripts…" : "Filter channels…";
    if (!project) {
      items = [];
      showNote("No VuGen project is configured yet. An admin can add one from the profile screen (Admin).");
      return;
    }
    showNote("Loading…");
    try {
      items = channel
        ? (await fetchLibraryScripts(channel, project)).scripts
        : (await fetchLibraryChannels(project)).channels.map((name) => ({ name }));
      renderList();
    } catch (error) {
      items = [];
      showNote(error.message, true);
    }
  }

  async function renderProjectHead() {
    let config;
    try {
      config = await loadProjects();
    } catch (error) {
      showNote(error.message, true);
      return false;
    }
    const current = selectedProject();
    const root = config.projects.find((p) => p.name === current)?.root ?? "";
    $("[data-project-head]").innerHTML = `
      <span>Project</span>
      ${config.projects.length > 1
        ? `<select data-project aria-label="Project" class="h-6 rounded-[3px] border border-line bg-page px-1.5 font-mono text-[12px] normal-case tracking-normal text-fg outline-none focus:border-accent">
             ${config.projects.map((p) => `<option value="${escapeHtml(p.name)}" ${p.name === current ? "selected" : ""}>${escapeHtml(p.name)}</option>`).join("")}
           </select>`
        : `<span class="font-mono text-[12px] normal-case tracking-normal text-accent">${escapeHtml(current || "none")}</span>`}
      <span class="min-w-0 flex-1 truncate text-right normal-case tracking-normal text-dim" title="${escapeHtml(root)}">${escapeHtml(root)}</span>`;
    return true;
  }

  host.addEventListener("click", (event) => {
    const target = /** @type {HTMLElement} */ (event.target);
    const open = target.closest("[data-open]");
    if (open) return onOpen(open.dataset.open);
    const channelBtn = target.closest("[data-channel]");
    if (channelBtn) {
      channel = channelBtn.dataset.channel;
      filterInput.value = "";
      void loadList();
      return;
    }
    if (target.closest("[data-back]")) {
      channel = null;
      filterInput.value = "";
      void loadList();
    }
  });
  host.addEventListener("change", (event) => {
    const select = /** @type {HTMLElement} */ (event.target).closest("[data-project]");
    if (!select) return;
    selectProject(select.value);
    channel = null;
    filterInput.value = "";
    void renderProjectHead().then((ok) => ok && loadList());
  });
  filterInput.addEventListener("input", renderList);

  return {
    /** Tampilkan dan segarkan isinya (daftar project bisa berubah oleh admin). */
    async show() {
      host.hidden = false;
      if (visible) return;
      visible = true;
      renderRecent();
      if (await renderProjectHead()) {
        renderRecent(); // breadcrumb "Recently opened" butuh daftar project
        await loadList();
      }
    },
    hide() {
      host.hidden = true;
      visible = false;
    },
  };
}
