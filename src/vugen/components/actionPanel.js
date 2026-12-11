/**
 * Action management panel (left sidebar).
 * vuser_init / vuser_end: fixed (no toggle/reorder).
 * Active actions: checkbox + ↑↓ reorder + hover pencil rename.
 * Passive actions: checkbox to activate + hover pencil rename.
 * Order/active changes are local until Save is clicked.
 */

import { getState, subscribe } from "../store.js";
import { addAction as apiAdd, renameAction as apiRename, setActionOrder as apiOrder } from "../api.js";
import { toast } from "../utils/toast.js";

/** @type {HTMLElement|null} */
let contentEl = null;
/** @type {string|null} */
let projectPath = null;
/** @type {string|null} */
let lastProjectPath = null;
/** @type {((path: string) => Promise<void>)|null} */
let onReload = null;
/** @type {((activeNames: string[]) => void)|null} */
let onActiveChange = null;
/** @type {Function|null} */
let unsubscribe = null;

/** Local pending active list (full objects, in display order) */
/** @type {{name: string, file: string}[]|null} */
let localActive = null;
/** Names as persisted on disk — for dirty check */
/** @type {string[]|null} */
let savedActiveNames = null;

function nameOf(filePath) {
  return filePath.replace(/\.c$/i, "");
}

function isDirty() {
  if (!localActive || !savedActiveNames) return false;
  if (localActive.length !== savedActiveNames.length) return true;
  return localActive.some((a, i) => a.name !== savedActiveNames[i]);
}

function getProjectSnapshot(project) {
  const rl = project.runLogic;
  const initFile = rl.init ?? null;
  const endFile = rl.end ?? null;
  const fileSet = new Set(project.files.map(f => f.path));
  const savedActive = (rl.actions ?? [])
    .filter(a => a.file !== initFile && a.file !== endFile && fileSet.has(a.file))
    .map(a => ({ name: a.name ?? nameOf(a.file), file: a.file }));
  const activeSet = new Set(savedActive.map(a => a.file));
  const allPassive = project.files
    .filter(f => f.ext === ".c" && !f.path.includes("/") && f.path !== initFile && f.path !== endFile && !activeSet.has(f.path))
    .map(f => ({ name: nameOf(f.path.split("/").pop() ?? f.path), file: f.path }));
  return {
    init: initFile ? { name: nameOf(initFile), file: initFile } : null,
    end: endFile ? { name: nameOf(endFile), file: endFile } : null,
    savedActive,
    allPassive,
  };
}

function renderFixed({ name }, role) {
  return `<div class="flex items-center gap-1 px-2 py-[2px]">
    <span class="w-3 shrink-0"></span>
    <span class="flex-1 truncate font-mono text-[11px] text-[#3d4f63]" title="${name}.c">${name}</span>
    <span class="shrink-0 text-[9px] text-[#2e3a47]">${role}</span>
  </div>`;
}

const ICON_PENCIL = `<svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M11.013 1.427a1.75 1.75 0 0 1 2.474 0l1.086 1.086a1.75 1.75 0 0 1 0 2.474l-8.61 8.61c-.21.21-.47.364-.756.445l-3.251.93a.75.75 0 0 1-.927-.928l.929-3.25c.081-.286.235-.547.445-.758l8.61-8.61Z"/></svg>`;
const ICON_UP    = `<svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M3.47 11.78a.75.75 0 0 1 0-1.06l4.25-4.25a.75.75 0 0 1 1.06 0l4.25 4.25a.75.75 0 0 1-1.06 1.06L8 8.06l-3.47 3.72a.75.75 0 0 1-1.06 0Z"/></svg>`;
const ICON_DOWN  = `<svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M12.78 4.22a.75.75 0 0 1 0 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L3.22 5.28a.75.75 0 0 1 1.06-1.06L8 7.94l3.72-3.72a.75.75 0 0 1 1.06 0Z"/></svg>`;

function renderAction({ name, file }, isActive, idx, total) {
  const upDis = idx === 0;
  const downDis = idx === total - 1;
  const moveBtnBase = "flex h-4 w-4 shrink-0 items-center justify-center rounded text-[#5b6572] hover:text-[#c9d1d9] disabled:opacity-20 disabled:cursor-default";
  const renameBtnBase = "action-rename flex h-4 w-4 shrink-0 items-center justify-center rounded text-[#5b6572] hover:text-[#c9d1d9] opacity-0 group-hover:opacity-100 transition-opacity";
  return `<div class="action-row group flex items-center gap-1 px-2 py-[2px] hover:bg-[#1b212b]">
    <input type="checkbox" class="action-toggle shrink-0 cursor-pointer accent-[#d2a24c]"
           data-name="${name}" data-file="${file}" ${isActive ? "checked" : ""}
           title="${isActive ? "Remove from run order" : "Add to run order"}" />
    <span class="flex-1 min-w-0 truncate font-mono text-[11px] ${isActive ? "text-[#c9d1d9]" : "text-[#5b6572]"} select-none"
          title="${name}.c">${name}</span>
    <button class="${renameBtnBase}" data-name="${name}" data-file="${file}" title="Rename">${ICON_PENCIL}</button>
    ${isActive
      ? `<button class="action-up ${moveBtnBase}" data-name="${name}" ${upDis ? "disabled" : ""} title="Move up">${ICON_UP}</button>
         <button class="action-down ${moveBtnBase}" data-name="${name}" ${downDis ? "disabled" : ""} title="Move down">${ICON_DOWN}</button>`
      : ""}
  </div>`;
}

function renderSaveBar() {
  return `<div id="actionSaveBar" class="${isDirty() ? "flex" : "hidden"} sticky top-0 z-10 items-center justify-between border-b border-[#d2a24c]/30 bg-[#1c1600] px-2 py-1.5">
    <span class="text-[10px] font-medium text-[#d2a24c]">Unsaved</span>
    <div class="flex gap-1">
      <button id="actionDiscard" class="h-5 rounded border border-[#2a3644] px-2 text-[10px] text-[#7d8896] hover:border-[#3d4f63] hover:text-[#c9d1d9]">Discard</button>
      <button id="actionSave" class="h-5 rounded bg-[#d2a24c] px-3 text-[10px] font-medium text-[#1c1200] hover:bg-[#e0b35a]">Save</button>
    </div>
  </div>`;
}

function render(project) {
  if (!contentEl) return;

  if (!project) {
    localActive = null;
    savedActiveNames = null;
    contentEl.innerHTML = `<div class="px-3 py-2 text-[11px] text-[#5b6572]">No project open.</div>`;
    return;
  }

  projectPath = project.path;
  const { init, end, savedActive, allPassive } = getProjectSnapshot(project);

  if (localActive === null) {
    localActive = savedActive.map(a => ({ ...a }));
    savedActiveNames = savedActive.map(a => a.name);
  }

  const localActiveSet = new Set(localActive.map(a => a.name));
  const existingFiles = new Set(project.files.map(f => f.path));
  // also include saved-active items that were locally unchecked (only if file still exists)
  const removedFromActive = savedActive.filter(a => !localActiveSet.has(a.name) && existingFiles.has(a.file));
  const displayPassive = [
    ...allPassive.filter(a => !localActiveSet.has(a.name)),
    ...removedFromActive,
  ];

  const rows = [];
  if (init) rows.push(renderFixed(init, "init"));
  localActive.forEach((a, i) => rows.push(renderAction(a, true, i, localActive.length)));
  displayPassive.forEach(a => rows.push(renderAction(a, false, -1, -1)));
  if (end) rows.push(renderFixed(end, "end"));

  contentEl.innerHTML = renderSaveBar() + (rows.length === 0
    ? `<div class="px-3 py-2 text-[11px] text-[#5b6572]">No .c files found. Use + to add one.</div>`
    : rows.join(""));

  // Wire events — use contentEl scope, never document.querySelector
  contentEl.querySelectorAll(".action-toggle").forEach(cb => {
    cb.addEventListener("change", () => handleToggle(cb.dataset.name, cb.dataset.file, cb.checked, project));
  });
  contentEl.querySelectorAll(".action-up").forEach(btn => {
    btn.addEventListener("click", () => handleMove(btn.dataset.name, -1, project));
  });
  contentEl.querySelectorAll(".action-down").forEach(btn => {
    btn.addEventListener("click", () => handleMove(btn.dataset.name, 1, project));
  });
  contentEl.querySelectorAll(".action-rename").forEach(btn => {
    btn.addEventListener("click", () => startRename(btn.dataset.name, btn.dataset.file, project));
  });
  contentEl.querySelector("#actionSave")?.addEventListener("click", () => void commitSave());
  contentEl.querySelector("#actionDiscard")?.addEventListener("click", () => {
    localActive = savedActive.map(a => ({ ...a }));
    render(project);
  });
  onActiveChange?.(localActive.map(a => a.name));
}

function handleToggle(name, file, checked, project) {
  if (!localActive) return;
  if (checked) {
    if (!localActive.some(a => a.name === name)) localActive.push({ name, file });
  } else {
    localActive = localActive.filter(a => a.name !== name);
  }
  render(project);
}

function handleMove(name, delta, project) {
  if (!localActive) return;
  const idx = localActive.findIndex(a => a.name === name);
  if (idx < 0) return;
  const newIdx = idx + delta;
  if (newIdx < 0 || newIdx >= localActive.length) return;
  [localActive[idx], localActive[newIdx]] = [localActive[newIdx], localActive[idx]];
  render(project);
}

async function commitSave() {
  if (!projectPath || !localActive) return;
  const names = localActive.map(a => a.name);
  try {
    const result = await apiOrder({ path: projectPath, actions: names });
    if (result.noConfigFile) console.warn("No .usr / default.usp — run order not persisted.");
    // Reset local state so next render re-reads from server
    localActive = null;
    savedActiveNames = null;
    await onReload?.(projectPath);
  } catch (e) {
    toast(`Failed to save action order: ${e.message}`, "error");
  }
}

function startRename(name, file, project) {
  if (!name || !file) return;

  // Find the name span in the row of this action
  const row = [...contentEl.querySelectorAll(".action-row")].find(r => {
    const btn = r.querySelector(".action-rename");
    return btn?.dataset.name === name;
  });
  if (!row) return;

  const nameSpan = row.querySelector(`span[title="${name}.c"]`);
  if (!nameSpan) return;

  const input = document.createElement("input");
  input.type = "text";
  input.value = name;
  input.className = "h-4 w-full font-mono text-[11px] bg-[#1b212b] text-[#c9d1d9] border border-[#d2a24c] rounded px-1 outline-none";
  nameSpan.replaceWith(input);
  input.select();

  let committed = false;
  const commit = async () => {
    if (committed) return;
    committed = true;
    const newName = input.value.trim();
    if (newName && newName !== name) {
      try {
        await apiRename({ path: project.path, oldName: name, newName });
        // Keep local order consistent after rename
        if (localActive) {
          const entry = localActive.find(a => a.name === name);
          if (entry) { entry.name = newName; entry.file = `${newName}.c`; }
        }
        if (savedActiveNames) {
          const idx = savedActiveNames.indexOf(name);
          if (idx >= 0) savedActiveNames[idx] = newName;
        }
        await onReload?.(project.path);
      } catch (e) {
        toast(`Rename failed: ${e.message}`, "error");
        input.replaceWith(nameSpan);
      }
    } else {
      input.replaceWith(nameSpan);
    }
  };

  input.addEventListener("blur", commit);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); input.blur(); }
    if (e.key === "Escape") { committed = true; input.replaceWith(nameSpan); }
  });
}

export function handleAddAction() {
  if (!projectPath || !contentEl) return;
  if (contentEl.querySelector(".add-action-input")) return;

  const row = document.createElement("div");
  row.className = "flex items-center gap-1 px-2 py-[2px] bg-[#1b212b]";
  const input = document.createElement("input");
  input.type = "text";
  input.placeholder = "action_name";
  input.className = "add-action-input h-5 w-full font-mono text-[11px] bg-[#141922] text-[#c9d1d9] border border-[#d2a24c] rounded px-1 outline-none";
  row.appendChild(input);
  contentEl.prepend(row);
  input.focus();

  let done = false;
  const commit = async () => {
    if (done) return;
    done = true;
    const name = input.value.trim();
    row.remove();
    if (!name) return;
    try {
      await apiAdd({ path: projectPath, name });
      await onReload?.(projectPath);
    } catch (e) {
      toast(`Failed to add action: ${e.message}`, "error");
    }
  };
  input.addEventListener("blur", commit);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); input.blur(); }
    if (e.key === "Escape") { done = true; row.remove(); }
  });
}

/** Current active action names (reflects unsaved UI state) */
export function getActiveActions() {
  return localActive ? localActive.map(a => a.name) : null;
}

export function createActionPanel(container, { onReload: reload, onActiveChange: onActive } = {}) {
  contentEl = container;
  onReload = reload ?? null;
  onActiveChange = onActive ?? null;
  localActive = null;
  savedActiveNames = null;
  lastProjectPath = null;

  const { project } = getState();
  projectPath = project?.path ?? null;
  lastProjectPath = projectPath;
  render(project);

  unsubscribe = subscribe(() => {
    const { project } = getState();
    const newPath = project?.path ?? null;
    if (newPath !== lastProjectPath) {
      // New project opened — reset local state
      localActive = null;
      savedActiveNames = null;
      lastProjectPath = newPath;
    }
    projectPath = newPath;
    render(project);
  });

  return {
    destroy() {
      unsubscribe?.();
      contentEl = null;
      unsubscribe = null;
      onReload = null;
      onActiveChange = null;
      localActive = null;
      savedActiveNames = null;
    },
  };
}
