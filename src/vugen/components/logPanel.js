/**
 * src/components/logPanel.js — Panel log live.
 */

import { subscribe, getState } from "../store.js";
import { escapeHtml } from "../../shared/html.js";

/** @type {HTMLElement|null} */
let root = null;
/** @type {HTMLElement|null} */
let contentEl = null;
/** @type {Function|null} */
let unsubscribe = null;
/** @type {HTMLElement|null} */
let countEl = null;
/** @type {boolean} */
let autoScroll = true;
/** Jumlah baris yang sudah dirender — untuk incremental append */
let renderedCount = 0;
/** runId yang sedang dirender — reset renderedCount saat run baru */
let renderedRunId = "";
/** Active level filters (all shown by default) */
const visibleLevels = { info: true, warn: true, error: true };

const MAX_DISPLAY = 500;

function getLevelColor(level) {
  switch (level) {
    case "error": return "text-danger";
    case "warn": return "text-warn";
    default: return "text-fg-subtle";
  }
}

function getLevelIcon(level) {
  switch (level) {
    case "error": return "✗";
    case "warn": return "⚠";
    default: return "·";
  }
}

function formatTime(ts) {
  const date = new Date(ts);
  return date.toLocaleTimeString("en-US", { hour12: false }) + "." + String(date.getMilliseconds()).padStart(3, "0");
}

function rowHtml(entry) {
  const location = entry.file ? `${entry.file}:${entry.line ?? ""}` : "";
  const hidden = !visibleLevels[entry.level] ? " hidden" : "";
  // Lokasi bisa diklik (atau baris di-double-click) untuk lompat ke baris itu di editor
  const jump = entry.file && entry.line ? ` data-file="${escapeHtml(entry.file)}" data-line="${escapeHtml(String(entry.line))}"` : "";
  const locationClass = jump ? "log-loc cursor-pointer text-info-muted hover:text-info hover:underline" : "text-muted";
  const locationTitle = jump ? `Go to ${location}` : location;
  return `<div class="log-row grid grid-cols-[84px_minmax(0,1fr)] @[34rem]:grid-cols-[84px_104px_minmax(0,1fr)] items-baseline gap-x-3 px-3 py-0.5 hover:bg-surface ${getLevelColor(entry.level)}${hidden}" data-level="${entry.level}"${jump}><span class="font-mono text-[11px] tabular-nums text-dim">${formatTime(entry.ts)}</span><span class="truncate font-mono text-[11px] ${locationClass}" title="${escapeHtml(locationTitle)}">${escapeHtml(location)}</span><span class="col-span-2 @[34rem]:col-span-1 text-[12px] leading-snug [overflow-wrap:anywhere]"><span class="mr-1 inline-block w-3 text-center">${getLevelIcon(entry.level)}</span>${escapeHtml(entry.msg)}</span></div>`;
}

function render() {
  if (!contentEl) return;
  const state = getState();
  const run = state.currentRun;
  const logs = run?.log || [];
  const runId = run?.runId ?? "";

  // Run baru atau log dikosongkan → full re-render
  if (runId !== renderedRunId || logs.length < renderedCount) {
    renderedRunId = runId;
    renderedCount = 0;
    if (logs.length === 0) {
      contentEl.innerHTML = '<div class="p-4 text-center text-[12px] text-dim">No log entries yet — run a script to see output</div>';
      if (countEl) countEl.textContent = "0";
      return;
    }
    // Full render: tampilkan MAX_DISPLAY terakhir
    const start = Math.max(0, logs.length - MAX_DISPLAY);
    contentEl.innerHTML = logs.slice(start).map(rowHtml).join("");
    renderedCount = logs.length;
    if (countEl) countEl.textContent = String(logs.length);
    if (autoScroll) contentEl.scrollTop = contentEl.scrollHeight;
    return;
  }

  // Incremental: hanya append baris baru
  if (logs.length <= renderedCount) return;

  // Baris pertama dari run yang tadinya kosong: buang pesan "No log entries yet"
  if (renderedCount === 0) contentEl.innerHTML = "";

  // Batasi MAX_DISPLAY total: buang baris awal bila perlu
  const newEntries = logs.slice(renderedCount);
  const totalAfter = renderedCount + newEntries.length;
  if (totalAfter > MAX_DISPLAY) {
    const excess = totalAfter - MAX_DISPLAY;
    const rows = contentEl.querySelectorAll(".log-row");
    for (let i = 0; i < Math.min(excess, rows.length); i++) rows[i].remove();
  }

  contentEl.insertAdjacentHTML("beforeend", newEntries.map(rowHtml).join(""));
  renderedCount = logs.length;
  if (countEl) countEl.textContent = String(logs.length);
  if (autoScroll) contentEl.scrollTop = contentEl.scrollHeight;
}

function onStateChange() {
  render();
}

function applyFilter() {
  if (!contentEl) return;
  contentEl.querySelectorAll(".log-row").forEach(row => {
    row.classList.toggle("hidden", !visibleLevels[row.dataset.level]);
  });
}

// Class ditulis utuh (bukan disusun dari variabel) supaya Tailwind bisa menemukannya saat build.
const FILTER_CLASS = {
  info: "border-info/40 text-info",
  warn: "border-warn/40 text-warn",
  error: "border-danger/40 text-danger",
};

function makeFilterBtn(level, label) {
  return `<button data-filter="${level}" class="log-filter h-5 rounded border px-1.5 text-[10px] font-medium ${FILTER_CLASS[level]}" title="Toggle ${label}">${label}</button>`;
}

/**
 * @param {HTMLElement} container
 * @param {{ onOpenLocation?: (file: string, line: number) => void }} [options]
 */
export function createLogPanel(container, { onOpenLocation } = {}) {
  root = container;
  root.innerHTML = `
    <div class="flex h-full flex-col bg-surface">
      <div class="panel-toolbar flex-wrap">
        <span class="text-[12px] font-medium text-fg">Log</span>
        <span id="logCount" class="ui-count">0</span>
        <div class="flex items-center gap-1">
          ${makeFilterBtn("info", "Info")}
          ${makeFilterBtn("warn", "Warn")}
          ${makeFilterBtn("error", "Error")}
        </div>
        <button id="logClear" class="h-5 rounded border border-line-strong px-1.5 text-[10px] text-muted hover:border-line-hover hover:text-fg-soft" title="Clear log">Clear</button>
        <label class="ml-auto flex cursor-pointer items-center gap-2 text-[11px] text-muted">
          <input type="checkbox" id="autoScroll" checked class="accent-accent">
          Auto-scroll
        </label>
      </div>
      <div id="content" class="@container min-h-0 flex-1 overflow-y-auto py-1"></div>
    </div>
  `;
  contentEl = root.querySelector("#content");
  countEl = root.querySelector("#logCount");
  const openFrom = (/** @type {Element|null} */ row) => {
    if (row instanceof HTMLElement && row.dataset.file && row.dataset.line) onOpenLocation?.(row.dataset.file, Number(row.dataset.line));
  };
  contentEl.addEventListener("click", (event) => {
    const loc = /** @type {HTMLElement} */ (event.target).closest(".log-loc");
    if (loc) openFrom(loc.closest(".log-row"));
  });
  contentEl.addEventListener("dblclick", (event) => {
    openFrom(/** @type {HTMLElement} */ (event.target).closest(".log-row"));
  });
  root.querySelector("#autoScroll").addEventListener("change", (e) => {
    autoScroll = e.target.checked;
  });

  root.querySelector("#logClear")?.addEventListener("click", () => {
    if (contentEl) contentEl.innerHTML = "";
    renderedCount = 0;
    if (countEl) countEl.textContent = "0";
  });

  root.querySelectorAll(".log-filter").forEach(btn => {
    btn.addEventListener("click", () => {
      const level = btn.dataset.filter;
      visibleLevels[level] = !visibleLevels[level];
      btn.style.opacity = visibleLevels[level] ? "1" : "0.3";
      applyFilter();
    });
  });

  unsubscribe = subscribe(onStateChange);
  onStateChange();

  return {
    destroy() {
      unsubscribe?.();
      unsubscribe = null;
      root = null;
      contentEl = null;
      countEl = null;
      renderedCount = 0;
      renderedRunId = "";
    },
  };
}
