/**
 * src/components/outlinePanel.js — Tx Map: daftar lr_start_transaction di semua file .c,
 * di-parse saat project dimuat. Klik baris → navigasi ke file:line di editor.
 */

import { readFile } from "../api.js";
import { getState, subscribe } from "../store.js";

/** @type {HTMLElement|null} */
let root = null;
/** @type {HTMLElement|null} */
let contentEl = null;
/** @type {Function|null} */
let unsubscribe = null;
/** @type {((path: string, line: number) => void)|null} */
let onNavigate = null;

/** Project path saat scan terakhir; cegah re-scan bila project sama */
let lastProjectPath = "";
/** Jumlah file yang berhasil dibaca pada scan terakhir */
let lastScannedCount = 0;

/** @type {{ name: string, file: string, line: number }[]} */
let entries = [];

/** Nama file pendek dari path */
function shortName(filePath) {
  return filePath.split(/[\\/]/).pop() ?? filePath;
}

/** Scan satu file: kembalikan semua lr_start_transaction dengan nomor baris */
function scanContent(content, filePath) {
  const result = [];
  const lines = content.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.includes("lr_start_transaction")) continue;

    // Pola 1: string literal — lr_start_transaction("nama")
    const literal = /lr_start_transaction\s*\(\s*"([^"]+)"/.exec(line);
    if (literal) {
      result.push({ name: literal[1], file: filePath, line: i + 1 });
      continue;
    }

    // Pola 2: lr_eval_string("{paramName}") — cari lr_save_string di atas
    const evalParam = /lr_start_transaction\s*\(\s*lr_eval_string\s*\(\s*"\{([^}]+)\}"/.exec(line);
    if (evalParam) {
      const paramName = evalParam[1];
      let resolved = null;
      // Cari lr_save_string("nilai", "paramName") dalam 15 baris ke atas
      for (let j = i - 1; j >= Math.max(0, i - 15); j--) {
        const save = new RegExp(`lr_save_string\\s*\\(\\s*"([^"]+)"\\s*,\\s*"${paramName}"`).exec(lines[j]);
        if (save) { resolved = save[1]; break; }
      }
      result.push({ name: resolved ?? `{${paramName}}`, file: filePath, line: i + 1 });
      continue;
    }

    // Pola 3: ekspresi lain — tampilkan apa adanya
    const expr = /lr_start_transaction\s*\(([^)]+)/.exec(line);
    if (expr) {
      result.push({ name: expr[1].trim(), file: filePath, line: i + 1 });
    }
  }
  return result;
}

function renderEntries(noProject = false) {
  if (!contentEl) return;

  if (noProject) {
    contentEl.innerHTML = `<div class="p-4 text-center text-[12px] text-[#5b6572]">No folder open — open a script folder to see transactions</div>`;
    return;
  }

  if (entries.length === 0) {
    contentEl.innerHTML = `<div class="p-4 text-center text-[12px] text-[#5b6572]">No lr_start_transaction found (scanned ${lastScannedCount} file${lastScannedCount === 1 ? "" : "s"})</div>`;
    return;
  }

  const byFile = new Map();
  for (const e of entries) {
    if (!byFile.has(e.file)) byFile.set(e.file, []);
    byFile.get(e.file).push(e);
  }

  const html = [...byFile.entries()].map(([filePath, rows]) => {
    const fileName = shortName(filePath);
    const rowsHtml = rows.map(e => `
      <div class="outline-row flex cursor-pointer items-baseline gap-2 px-3 py-1 hover:bg-[#1b212b]"
           data-file="${filePath.replace(/"/g, "&quot;")}" data-line="${e.line}">
        <span class="w-9 shrink-0 text-right font-mono text-[10px] tabular-nums text-[#5b6572]">${e.line}</span>
        <span class="min-w-0 flex-1 truncate font-mono text-[12px] text-[#c9d1d9]">${e.name}</span>
      </div>
    `).join("");

    return `
      <div class="outline-group">
        <div class="sticky top-0 z-10 flex items-center gap-2 border-b border-[#232a33] bg-[#141922] px-3 py-1">
          <span class="min-w-0 flex-1 truncate font-mono text-[11px] text-[#5b8db8]" title="${filePath.replace(/"/g, "&quot;")}">${fileName}</span>
          <span class="shrink-0 text-[10px] text-[#5b6572]">${rows.length}</span>
        </div>
        ${rowsHtml}
      </div>
    `;
  }).join("");

  contentEl.innerHTML = html;

  contentEl.querySelectorAll(".outline-row").forEach(row => {
    row.addEventListener("click", () => {
      const file = row.dataset.file;
      const line = Number(row.dataset.line);
      onNavigate?.(file, line);
    });
  });
}

function setLoading() {
  if (contentEl) contentEl.innerHTML = `<div class="p-4 text-center text-[12px] text-[#5b6572]">Scanning…</div>`;
}

async function scanProject(project) {
  if (!project) {
    entries = [];
    lastProjectPath = "";
    lastScannedCount = 0;
    renderEntries(true);
    return;
  }
  if (project.path === lastProjectPath) return;
  lastProjectPath = project.path;
  entries = [];
  lastScannedCount = 0;

  setLoading();

  const cFiles = project.files.filter(f => f.ext === ".c");

  // Urutan sesuai run logic: init → actions (berurutan) → end → sisanya alfabet
  const actions = project.runLogic?.actions ?? [];
  const actionOrder = new Map(actions.map((a, i) => [a.file, i + 1]));
  const initFile = project.runLogic?.init ?? null;
  const endFile = project.runLogic?.end ?? null;
  cFiles.sort((a, b) => {
    const orderOf = f => f === initFile ? 0 : (actionOrder.get(f) ?? (f === endFile ? Infinity - 1 : Infinity));
    return orderOf(a.path) - orderOf(b.path) || a.path.localeCompare(b.path);
  });

  const all = [];
  let scanned = 0;
  for (const f of cFiles) {
    try {
      const { text } = await readFile(project.path, f.path);
      scanned++;
      all.push(...scanContent(text, f.path));
    } catch {
      // file tidak bisa dibaca — lewati
    }
  }

  // Urutan entry dalam satu file tetap per baris; antar file sudah sesuai cFiles order di atas
  entries = all;
  lastScannedCount = scanned;
  renderEntries(false);
}

function onStateChange() {
  const project = getState().project;
  scanProject(project);
}

/**
 * @param {HTMLElement} container
 * @param {{ onNavigate?: (path: string, line: number) => void }} [options]
 */
export function createOutlinePanel(container, { onNavigate: nav } = {}) {
  root = container;
  onNavigate = nav ?? null;
  lastProjectPath = "";
  entries = [];
  lastScannedCount = 0;

  root.innerHTML = `
    <div class="flex h-full flex-col bg-[#141922]">
      <div class="panel-toolbar">
        <span class="text-[12px] font-medium text-[#e6edf3]">Tx Map</span>
        <span class="text-[11px] text-[#5b6572]">lr_start_transaction</span>
        <button id="txMapRefresh" title="Rescan files"
          class="ml-auto h-6 rounded-[3px] border border-[#232a33] px-2 text-[11px] text-[#7d8896] hover:border-[#d2a24c] hover:text-[#e6edf3]">↺</button>
      </div>
      <div id="outlineContent" class="min-h-0 flex-1 overflow-y-auto text-[12px]"></div>
    </div>
  `;

  contentEl = root.querySelector("#outlineContent");
  root.querySelector("#txMapRefresh").addEventListener("click", () => {
    lastProjectPath = "";
    onStateChange();
  });

  unsubscribe = subscribe(onStateChange);

  return {
    destroy() {
      unsubscribe?.();
      unsubscribe = null;
      root = null;
      contentEl = null;
      onNavigate = null;
    },
  };
}
