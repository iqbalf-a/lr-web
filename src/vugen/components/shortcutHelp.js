/**
 * src/vugen/components/shortcutHelp.js — Daftar shortcut keyboard VuGen.
 *
 * Dibuka lewat tombol "Shortcuts" di toolbar atau tombol `?` (saat fokus tidak di kolom teks/editor).
 * Esc / klik di luar menutupnya.
 */

import { escapeHtml } from "../../shared/html.js";

/** @type {{ title: string, items: [string, string][] }[]} */
export const SHORTCUT_GROUPS = [
  {
    title: "Run",
    items: [
      ["F5", "Run the script (Resume when paused at a breakpoint)"],
      ["Shift+F5", "Stop the run"],
      ["Click left of line number", "Toggle a breakpoint (red dot)"],
    ],
  },
  {
    title: "Editor",
    items: [
      ["Ctrl+S", "Save the current file"],
      ["Ctrl+F", "Find in file"],
      ["Ctrl+H", "Find and replace"],
      ["F3 / Shift+F3", "Next / previous match"],
      ["Shift+Alt+F", "Beautify (reindent) the file"],
      ["Ctrl+Z / Ctrl+Y", "Undo / redo"],
      ["Ctrl+Space", "Autocomplete parameters and functions"],
    ],
  },
  {
    title: "General",
    items: [
      ["?", "Show this list"],
      ["Esc", "Close a menu or dialog"],
    ],
  },
];

/** @type {HTMLElement|null} */
let overlay = null;

/** Tombol keyboard sebagai <kbd>; aksi mouse (mengandung spasi) sebagai teks biasa */
function keyHtml(keys) {
  return keys.split(" / ").map((key) => key.includes(" ")
    ? `<span class="text-[11px] text-muted">${escapeHtml(key)}</span>`
    : `<kbd class="rounded-[3px] border border-line-strong bg-raised px-1.5 py-px font-mono text-[11px] text-fg-soft">${escapeHtml(key)}</kbd>`).join(" / ");
}

function close() {
  overlay?.remove();
  overlay = null;
  document.removeEventListener("keydown", onKey, true);
}

/** @param {KeyboardEvent} event */
function onKey(event) {
  if (event.key === "Escape" || event.key === "?") {
    event.preventDefault();
    event.stopPropagation();
    close();
  }
}

export function toggleShortcutHelp() {
  if (overlay) { close(); return; }
  overlay = document.createElement("div");
  overlay.className = "fixed inset-0 z-400 flex items-center justify-center bg-black/55 p-4";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "Keyboard shortcuts");
  overlay.innerHTML = `
    <div class="max-h-full w-full max-w-120 overflow-auto rounded-[4px] border border-line-strong bg-surface text-fg shadow-[0_12px_32px_rgba(0,0,0,0.5)]" style="font-family:var(--font-sans)">
      <div class="flex items-center border-b border-line px-4 py-2.5">
        <h2 class="text-[13px] font-semibold">Keyboard shortcuts</h2>
        <button type="button" data-close aria-label="Close" class="ml-auto cursor-pointer text-[16px] leading-none text-muted hover:text-fg">×</button>
      </div>
      <div class="px-4 py-2">
        ${SHORTCUT_GROUPS.map((group) => `
          <div class="py-1.5">
            <div class="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">${escapeHtml(group.title)}</div>
            ${group.items.map(([keys, label]) => `
              <div class="flex items-center gap-3 py-0.5 text-[12px]">
                <span class="w-36 shrink-0">${keyHtml(keys)}</span>
                <span class="text-fg-subtle">${escapeHtml(label)}</span>
              </div>`).join("")}
          </div>`).join("")}
      </div>
    </div>`;
  overlay.addEventListener("click", (event) => {
    const target = /** @type {HTMLElement} */ (event.target);
    if (target === overlay || target.closest("[data-close]")) close();
  });
  document.addEventListener("keydown", onKey, true);
  document.body.append(overlay);
  /** @type {HTMLElement|null} */ (overlay.querySelector("[data-close]"))?.focus();
}
