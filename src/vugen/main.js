/**
 * VuGen Web — F1 + F4: buka folder script, edit, Save, Run, Snapshot, Log.
 *
 * Author: Moh. Iqbal Firman Ardiansyah
 */

import {
  getHealth,
  openProject,
  saveRuntimeSettings,
  readFile,
  saveFile,
  saveParameterSetting,
  addParameter,
  startRun,
  stopRun,
  resumeRun,
  getRun,
  getRunEvents,
} from "./api.js";
import { breadcrumbFor, loadProjects } from "./projects.js";
import { escapeHtml } from "../shared/html.js";
import { createStartPage } from "./components/startPage.js";
import { createEditor } from "./components/editor.js";
import { renderFileTree } from "./components/fileTree.js";
import { createToolbar, rememberRecent } from "./components/runToolbar.js";
import { createStepList, focusStep } from "./components/stepList.js";
import { callEndLine, statementStartLine } from "./utils/callRange.js";
import { focusStepAfterRun, formatMs, runFailure, stepGroupOf } from "./utils/steps.js";
import { createSnapshotPanel } from "./components/snapshotPanel.js";
import { createParameterPanel } from "./components/parameterPanel.js";
import { createLogPanel } from "./components/logPanel.js";
import { createTransactionsPanel } from "./components/transactionsPanel.js";
import { createParamBar } from "./components/paramBar.js";
import { openParamModal } from "./components/paramModal.js";
import { createToolboxPanel } from "./components/toolboxPanel.js";
import { createSearchPanel } from "./components/searchPanel.js";
import { createOutlinePanel } from "./components/outlinePanel.js";
import { createActionPanel, handleAddAction, getActiveActions } from "./components/actionPanel.js";
import { createToolsPanel } from "./components/toolsPanel.js";
import { toggleShortcutHelp } from "./components/shortcutHelp.js";
import { createRunSettings } from "./components/runSettings.js";
import { toggleLibraryPicker } from "./components/libraryPicker.js";
import { showOpeningDialog, completeOpeningDialog, failOpeningDialog } from "./components/openingDialog.js";
import { isModeActive } from "../shell/session.js";
import { choose } from "../shared/dialog.js";
import { initStore } from "./store.js";
import { extractSymbols } from "./utils/vugenComplete.js";
import { initPanelResizer } from "./utils/panelResizer.js";

const els = {
  scriptPath: document.querySelector("#scriptPath"),
  scriptPathHistory: document.querySelector("#scriptPathHistory"),
  openBtn: document.querySelector("#openBtn"),
  runBtn: document.querySelector("#runBtn"),
  stopBtn: document.querySelector("#stopBtn"),
  resumeBtn: document.querySelector("#resumeBtn"),
  status: document.querySelector("#status"),
  fileTree: document.querySelector("#fileTree"),
  tabBar: document.querySelector("#tabBar"),
  paramBar: document.querySelector("#paramBar"),
  editor: document.querySelector("#editor"),
  stepList: document.querySelector("#stepList"),
  snapshotPanel: document.querySelector("#snapshotPanel"),
  parameterPanel: document.querySelector("#parameterPanel"),
  logPanel: document.querySelector("#logPanel"),
  transactionsPanel: document.querySelector("#transactionsPanel"),
  toolboxPanel: document.querySelector("#toolboxPanel"),
  searchPanel: document.querySelector("#searchPanel"),
  outlinePanel: document.querySelector("#outlinePanel"),
  toolsPanel: document.querySelector("#toolsPanel"),
  panelTabBar: document.querySelector("#panelTabBar"),
  paramsSectionBtn: document.querySelector("#paramsSectionBtn"),
  actionSection: document.querySelector("#actionSection"),
  actionList: document.querySelector("#actionList"),
  addActionBtn: document.querySelector("#addActionBtn"),
  panelContainer: document.querySelector("#panelContainer"),
  iterationsInput: document.querySelector("#iterations"),
  continueOnErrorCheckbox: document.querySelector("#continueOnError"),
  iterationDelayInput: document.querySelector("#iterationDelay"),
  newUserEachIterationCheckbox: document.querySelector("#newUserEachIteration"),
  insecureTLSCheckbox: document.querySelector("#insecureTLS"),
  thinkTimeSelect: document.querySelector("#thinkTime"),
  runSettingsBtn: document.querySelector("#runSettingsBtn"),
  runSettingsPanel: document.querySelector("#runSettingsPanel"),
  runSettingsSummary: document.querySelector("#runSettingsSummary"),
  runSettingsLock: document.querySelector("#runSettingsLock"),
  rtsFile: document.querySelector("#rtsFile"),
  rtsNote: document.querySelector("#rtsNote"),
};

/** Input Runtime Settings (default.cfg [WEB]); `data-rts` = nama field di API */
const rtsInputs = [...document.querySelectorAll("[data-rts]")];

const { paramsSectionBtn } = els;
const ELS_OPTIONAL = new Set(["paramsSectionBtn", "actionSection", "actionList", "addActionBtn"]);
if (Object.entries(els).some(([k, v]) => !ELS_OPTIONAL.has(k) && v === null)) {
  throw new Error("Shell HTML incomplete: some elements were not found.");
}

initPanelResizer({
  leftEl: document.querySelector("#panelLeft"),
  rightEl: document.querySelector("#panelRight"),
  leftHandle: document.querySelector("#resizerLeft"),
  rightHandle: document.querySelector("#resizerRight"),
  resetBtn: document.querySelector("#layoutResetBtn"),
});

paramsSectionBtn?.addEventListener("click", () => {
  const project = store.get().project;
  if (!project) return;
  openParamModal(project.parameters, changeParameter, async (paramDef) => {
    try {
      await addParameter({ path: project.path, ...paramDef });
      const fresh = await openProject(project.path);
      store.set({ project: fresh, health: "ok", status: `Parameter {${paramDef.name}} added.` });
      return fresh.parameters;
    } catch (error) {
      // Jika parameter sudah ada di disk tapi belum terlihat di modal (store stale),
      // refresh project dulu agar user bisa melihat parameter yang sudah ada.
      if (error?.message?.includes("already exists")) {
        try {
          const fresh = await openProject(project.path);
          store.set({ project: fresh });
          error._freshParams = fresh.parameters;
        } catch { /* ignore refresh error */ }
      }
      store.set({ health: "error", status: `Failed to add {${paramDef.name}}: ${messageOf(error)}` });
      throw error;
    }
  }, project.path, async () => {
    const fresh = await openProject(project.path);
    store.set({ project: fresh });
    return fresh.parameters;
  });
});

const runSettings = createRunSettings({
  button: els.runSettingsBtn,
  panel: els.runSettingsPanel,
  summary: els.runSettingsSummary,
  lockNote: els.runSettingsLock,
  fields: {
    iterations: els.iterationsInput,
    delay: els.iterationDelayInput,
    newUser: els.newUserEachIterationCheckbox,
    continueOnError: els.continueOnErrorCheckbox,
    insecureTLS: els.insecureTLSCheckbox,
    thinkTime: els.thinkTimeSelect,
    ...Object.fromEntries(rtsInputs.map((input) => [input.dataset.rts, input])),
  },
});

/** Isi input Runtime Settings dari project (nilai default.cfg atau default VuGen). */
function applyRuntimeSettings(rts) {
  for (const input of rtsInputs) {
    const value = rts?.[input.dataset.rts];
    if (input.type === "checkbox") input.checked = value === true;
    else if (value !== undefined) input.value = String(value);
  }
  els.rtsFile.textContent = rts?.file ? `· ${rts.file}` : "· default.cfg (not created yet)";
  els.rtsNote.textContent = "Saved to default.cfg [WEB] when changed.";
}

for (const input of rtsInputs) {
  input.addEventListener("change", async () => {
    const project = store.get().project;
    if (!project) return;
    const field = input.dataset.rts;
    const changes = { [field]: input.type === "checkbox" ? input.checked : Number(input.value) };
    try {
      const saved = await saveRuntimeSettings({ path: project.path, changes });
      project.runtimeSettings = saved;
      applyRuntimeSettings(saved);
      els.rtsNote.textContent = `Saved to ${saved.file}.`;
    } catch (error) {
      applyRuntimeSettings(project.runtimeSettings); // kembalikan nilai terakhir yang valid
      els.rtsNote.textContent = `Not saved: ${messageOf(error)}`;
    }
  });
}

/** @type {Map<string, { text: string, saved: string }>} */
const docs = new Map();

window.addEventListener("beforeunload", (e) => {
  for (const doc of docs.values()) {
    if (doc.text !== doc.saved) { e.preventDefault(); return; }
  }
});

const store = initStore({
  /** @type {"checking" | "ok" | "warn" | "error"} */
  health: "checking",
  status: "Checking API…",
  /**
   * Tooltip dan aksi klik untuk pill status, hanya berlaku selama `status` masih teks yang sama
   * (status lain menimpanya tanpa perlu mengosongkan field ini).
   * @type {{ status: string, text: string, focus?: Object } | null}
   */
  statusDetail: null,
  /** @type {any} */
  project: null,
  /** @type {string | null} */
  activePath: null,
  /** @type {string | null} */
  currentRunId: null,
  /** @type {Object | null} */
  currentRun: null,
  /** @type {Object | null} */
  selectedStep: null,
  /** Grup step terpilih di daftar step: nomor iterasi, "init", atau "end" (satu-satunya sumber kebenaran) */
  selectedIteration: 1,
  /** @type {boolean} */
  isRunning: false,
  /** @type {boolean} */
  isPaused: false,
  /** Step yang sedang di-fetch (sebelum response tiba) — untuk animasi live */
  pendingStep: null,
  /** Live position from lineAt event — for non-HTTP line highlight */
  liveAt: null,
  /** Counter log entries — naik 1 tiap log baru; logPanel baca langsung dari currentRun.log */
  logCount: 0,
});

const renderParamBar = createParamBar(els.paramBar, { onChange: changeParameter, onOpenModal: () => paramsSectionBtn?.click() });

/** @type {EventSource | null} */
let eventSource = null;

/** Word wrap state (persists across tab switches and reloads) */
let wordWrapEnabled = localStorage.getItem("vugen-web:wordWrap") !== "false";

/** Breakpoints per file path: Map<path, Set<lineNumber>> */
const breakpoints = new Map();

const editor = createEditor(els.editor, {
  onChange: syncActiveDoc,
  onBreakpointsChange(lines) {
    const path = store.get().activePath;
    if (!path) return;
    if (lines.size > 0) breakpoints.set(path, lines);
    else breakpoints.delete(path);
  },
});
editor.setWordWrap(wordWrapEnabled);

let lastPendingSeq = null;
let lastLiveAt = null;

const browseBtn = document.querySelector("#browseBtn");

const projectChip = document.querySelector("#projectChip");
const projectChipName = document.querySelector("#projectChipName");
const pathZone = document.querySelector("#pathZone");

// Halaman awal menutupi editor selama belum ada folder script terbuka (lihat subscriber di bawah).
const startPage = createStartPage(document.querySelector("#startPage"), { onOpen: (path) => {
  els.scriptPath.value = path;
  void openProjectPath(path);
} });
if (!store.get().project) void startPage.show();

/**
 * Chip project di toolbar: breadcrumb "project / channel / script" bila folder ada di dalam root
 * project yang diatur admin, kalau tidak 2 segmen terakhir path. Path lengkap ada di tooltip.
 */
function renderProjectChip(scriptPath) {
  if (!scriptPath || !projectChip || !projectChipName) return;
  const { project, parts } = breadcrumbFor(scriptPath);
  const last = parts.length - 1;
  projectChipName.innerHTML = [
    ...(project ? [`<span class="text-accent">${escapeHtml(project)}</span>`] : []),
    ...parts.map((part, i) => `<span class="${i === last ? "font-semibold text-fg" : "text-muted"}">${escapeHtml(part)}</span>`),
  ].join(`<span class="px-1 text-dim">/</span>`);
  projectChip.removeAttribute("hidden");
  projectChip.title = scriptPath;
}

/** Klik pill status setelah run gagal: tampilkan step penyebabnya */
els.status.addEventListener("click", () => {
  const { status, statusDetail } = store.get();
  if (statusDetail?.status !== status || !statusDetail.focus) return;
  showStepAfterRun(statusDetail.focus);
});

/** Pilih step hasil run di daftar step dan tampilkan snapshot-nya (tanpa membuka file) */
function showStepAfterRun(step) {
  switchLeftTab("run");
  focusStep(step);
  switchPanel("snapshot");
}

document.querySelector("#changeProjectBtn")?.addEventListener("click", () => {
  projectChip?.setAttribute("hidden", "");
  pathZone?.classList.remove("hidden");
  els.scriptPath.focus();
});

/** Cache nilai DOM terakhir agar subscriber tidak menulis ulang properti yang sama */
const _prev = { runLabel: "", status: "", statusDetail: /** @type {any} */ (null), health: "", runDisabled: false, stopDisabled: true, resumeDisabled: true, browseDisabled: false, running: false, projectPath: "" };

store.subscribe((state) => {
  if (_prev.status !== state.status || _prev.statusDetail !== state.statusDetail) {
    _prev.status = state.status;
    _prev.statusDetail = state.statusDetail;
    const detail = state.statusDetail?.status === state.status ? state.statusDetail : null;
    const text = document.createElement("span");
    text.className = "min-w-0 truncate";
    text.textContent = state.status;
    els.status.replaceChildren(text);
    els.status.title = detail?.text ?? state.status;
    els.status.classList.toggle("is-action", Boolean(detail?.focus));
  }
  if (_prev.health !== state.health) { _prev.health = state.health; els.status.dataset.state = state.health; }
  const runDis = state.isRunning || !state.project;
  if (_prev.runDisabled !== runDis) { _prev.runDisabled = runDis; els.runBtn.disabled = runDis; }
  if (_prev.stopDisabled !== !state.isRunning) { _prev.stopDisabled = !state.isRunning; els.stopBtn.disabled = !state.isRunning; }
  if (_prev.resumeDisabled !== !state.isPaused) { _prev.resumeDisabled = !state.isPaused; els.resumeBtn.disabled = !state.isPaused; }
  if (browseBtn && _prev.browseDisabled !== state.isRunning) { _prev.browseDisabled = state.isRunning; browseBtn.disabled = state.isRunning; }

  // Project chip: collapse path input jadi chip nama folder setelah project dibuka
  const pp = state.project?.path ?? "";
  if (_prev.projectPath !== pp) {
    _prev.projectPath = pp;
    renderProjectChip(pp);
    if (state.project) {
      pathZone?.classList.add("hidden");
      startPage.hide();
    } else {
      projectChip?.setAttribute("hidden", "");
      pathZone?.classList.remove("hidden");
      void startPage.show();
    }
  }

  if (_prev.running !== state.isRunning) {
    _prev.running = state.isRunning;
    editor.setRunning(state.isRunning);
    runSettings.setLocked(state.isRunning);
  }
  // Label tombol Run: Run / Running… / Paused (berhenti di breakpoint, lanjut dengan Resume atau F5)
  const runLabel = !state.isRunning ? "run" : state.isPaused ? "paused" : "running";
  if (_prev.runLabel !== runLabel) {
    _prev.runLabel = runLabel;
    els.runBtn.innerHTML = runLabel === "running"
      ? '<svg class="animate-spin" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><circle cx="12" cy="12" r="10" stroke-opacity=".3"/><path d="M12 2a10 10 0 0 1 10 10"/></svg> Running\u2026'
      : runLabel === "paused"
        ? '<svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true"><rect x="1" y="0.5" width="3" height="9" rx="0.5"/><rect x="6" y="0.5" width="3" height="9" rx="0.5"/></svg> Paused'
        : '<svg width="9" height="10" viewBox="0 0 9 10" fill="currentColor" aria-hidden="true"><path d="M0 0.5L9 5L0 9.5V0.5Z"/></svg> Run';
    els.runBtn.title = runLabel === "paused" ? "Paused at a breakpoint. Resume (F5) or Stop (Shift+F5)" : "Run (F5)";
  }
  renderParamBar(state);

  // Highlight pending line (HTTP step) or live position (non-HTTP line) in editor
  const pending = state.pendingStep;
  const live = state.liveAt;
  const pendingSeq = pending?.seq ?? null;
  const liveKey = live ? `${live.file}:${live.line}` : null;
  if (pendingSeq !== lastPendingSeq || liveKey !== lastLiveAt) {
    lastPendingSeq = pendingSeq;
    lastLiveAt = liveKey;
    if (pending && pending.file === state.activePath && pending.line) {
      editor.highlightPendingLine(pending.line);
    } else if (live && live.file === state.activePath && live.line) {
      editor.highlightPendingLine(live.line);
    } else {
      editor.highlightPendingLine(null);
    }
  }
});

// Global Ctrl/Cmd+S (hanya saat mode VuGen tampil)
document.addEventListener("keydown", (event) => {
  if (!isModeActive("vugen")) return;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
    event.preventDefault();
    void saveActive();
  }
});

// F5 = Run, Shift+F5 = Stop (hanya saat mode VuGen tampil)
document.addEventListener("keydown", (event) => {
  if (!isModeActive("vugen")) return;
  if (event.key === "F5" && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    const { isRunning, isPaused, project } = store.get();
    if (event.shiftKey) {
      if (isRunning) void stopRunFlow();
    } else if (isPaused) {
      void resumeRunFlow(); // seperti VuGen: F5 melanjutkan run yang berhenti di breakpoint
    } else if (!isRunning && project) {
      els.runBtn.click();
    }
  }
});

// "?" = daftar shortcut, kecuali saat mengetik di kolom teks atau editor
document.addEventListener("keydown", (event) => {
  if (!isModeActive("vugen") || event.key !== "?" || event.ctrlKey || event.metaKey || event.altKey) return;
  const target = /** @type {HTMLElement} */ (event.target);
  if (target.closest("input, textarea, select, [contenteditable=''], [contenteditable='true'], .cm-editor")) return;
  event.preventDefault();
  toggleShortcutHelp();
});
document.querySelector("#shortcutHelpBtn")?.addEventListener("click", () => toggleShortcutHelp());

// Kursor/klik di mana pun pada area sebuah API di editor (dari `web_custom_request(` sampai `LAST);`)
// memilih step-nya dan menampilkan snapshot-nya, seperti di VuGen. Tanpa lompat balik ke editor.
editor.on("cursorActivity", () => {
  const state = store.get();
  const steps = state.currentRun?.steps;
  const file = state.activePath;
  if (!steps || !file) return;

  const line = editor.getCursor().line + 1; // 1-based
  const runLogic = state.project?.runLogic;

  // Kandidat: step di file ini & grup terpilih yang barisnya paling dekat di atas (atau sama dengan) kursor
  let candidate = null;
  for (const step of steps) {
    if (step.file !== file || step.line > line || stepGroupOf(step, runLogic) !== state.selectedIteration) continue;
    if (!candidate || step.line > candidate.line) candidate = step;
  }
  if (!candidate || line > callEndLine(editor.getValue(), candidate.line)) return; // kursor di luar area API mana pun

  if (candidate.seq !== state.selectedStep?.seq) {
    store.set({ selectedStep: candidate });
    switchPanel("snapshot");
  }
});

/** Buka file dan scroll ke baris tertentu; hapus viewState dulu agar restoreViewState tidak override focusLine */
async function navigateTo(path, line) {
  const d = docs.get(path);
  if (d) d.viewState = null;
  await openDoc(path);
  editor.focusLine(line);
}

/** Klik step di daftar -> buka file-nya di editor dan lompat ke barisnya */
async function revealStep(step) {
  const project = store.get().project;
  if (!project || !project.files.some((file) => file.path === step.file)) return;
  await navigateTo(step.file, step.line);
}

// Placeholder kolom path mengikuti folder root project default yang diatur admin; chip project
// digambar ulang karena breadcrumb-nya butuh daftar project.
loadProjects().then(({ projects, defaultProject }) => {
  const root = projects.find((p) => p.name === defaultProject)?.root;
  if (root) els.scriptPath.placeholder = `${root.replace(/[\\/]+$/, "")}${root.includes("\\") ? "\\" : "/"}…`;
  renderProjectChip(store.get().project?.path ?? "");
}).catch(() => {});


browseBtn?.addEventListener("click", () => {
  toggleLibraryPicker(browseBtn, (scriptPath) => {
    els.scriptPath.value = scriptPath;
    openProjectPath(scriptPath);
  });
});

createToolbar({
  input: els.scriptPath,
  datalist: els.scriptPathHistory,
  openButton: els.openBtn,
  runButton: els.runBtn,
  stopButton: els.stopBtn,
  onOpen: (path) => void openProjectPath(path),
  onRun: (options) => void startRunFlow(options),
  onStop: () => void stopRunFlow(),
  getIterations: () => parseInt(els.iterationsInput.value, 10) || 1,
  getContinueOnError: () => els.continueOnErrorCheckbox.checked,
  getIterationDelay: () => parseInt(els.iterationDelayInput.value, 10) || 0,
  getNewUserEachIteration: () => els.newUserEachIterationCheckbox.checked,
  getInsecureTLS: () => els.insecureTLSCheckbox.checked,
  getThinkTime: () => els.thinkTimeSelect.value,
});

// Panel tabs
/** Tab panel kanan: empat tab utama selalu tampil, sisanya di menu "More" (satu baris, tidak padat) */
const panelTabs = [
  { id: "snapshot", label: "Snapshot", el: els.snapshotPanel, primary: true },
  { id: "parameter", label: "Runtime Data", el: els.parameterPanel, primary: true },
  { id: "log", label: "Log", el: els.logPanel, primary: true },
  { id: "transactions", label: "Transactions", el: els.transactionsPanel, primary: true },
  { id: "toolbox", label: "Toolbox", el: els.toolboxPanel, hint: "Insert VuGen functions" },
  { id: "search", label: "Search", el: els.searchPanel, hint: "Find text in all script files" },
  { id: "outline", label: "Tx Map", el: els.outlinePanel, hint: "Transactions and requests per file" },
  { id: "tools", label: "Tools", el: els.toolsPanel, hint: "Convert and clean up script code" },
];
let activePanelId = "snapshot";

function renderPanelTabs() {
  const bar = els.panelTabBar;
  if (!bar) return;
  if (!bar.children.length) {
    const primary = panelTabs.filter((tab) => tab.primary);
    const more = panelTabs.filter((tab) => !tab.primary);
    bar.innerHTML = `
      ${primary.map((tab) => `<button type="button" class="ui-tab" role="tab" aria-selected="false" aria-controls="${tab.el?.id ?? ""}" data-panel="${tab.id}">${tab.label}</button>`).join("")}
      <div class="relative ml-auto flex">
        <button type="button" id="panelMoreBtn" class="ui-tab" role="tab" aria-selected="false" aria-haspopup="menu" aria-expanded="false">
          <span id="panelMoreLabel">More</span><span class="text-[9px]" aria-hidden="true">▾</span>
        </button>
        <div id="panelMoreMenu" role="menu" hidden
          class="absolute right-0 top-full z-50 mt-1 w-60 rounded-[4px] border border-line-strong bg-surface py-1 shadow-[0_12px_32px_rgba(0,0,0,0.5)]">
          ${more.map((tab) => `
            <button type="button" role="menuitem" data-panel="${tab.id}"
              class="flex w-full flex-col items-start px-3 py-1.5 text-left hover:bg-raised">
              <span class="text-[12px] text-fg">${tab.label}</span>
              <span class="text-[11px] text-muted">${tab.hint}</span>
            </button>`).join("")}
        </div>
      </div>`;
    const moreBtn = /** @type {HTMLButtonElement} */ (bar.querySelector("#panelMoreBtn"));
    const menu = /** @type {HTMLElement} */ (bar.querySelector("#panelMoreMenu"));
    const setMenu = (open) => {
      menu.hidden = !open;
      moreBtn.setAttribute("aria-expanded", String(open));
    };
    bar.querySelectorAll("button[data-panel]").forEach((btn) => {
      btn.addEventListener("click", () => {
        setMenu(false);
        switchPanel(/** @type {HTMLElement} */ (btn).dataset.panel);
      });
    });
    moreBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      setMenu(menu.hidden);
    });
    document.addEventListener("click", (event) => {
      if (!menu.hidden && !menu.contains(/** @type {Node} */ (event.target))) setMenu(false);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !menu.hidden) setMenu(false);
    });
  }
  bar.querySelectorAll('button[role="tab"][data-panel]').forEach((btn) => {
    btn.setAttribute("aria-selected", String(/** @type {HTMLElement} */ (btn).dataset.panel === activePanelId));
  });
  // Tab dari menu "More" yang aktif: tombol More memakai namanya dan tampil aktif
  const activeMore = panelTabs.find((tab) => tab.id === activePanelId && !tab.primary);
  const moreLabel = bar.querySelector("#panelMoreLabel");
  if (moreLabel) moreLabel.textContent = activeMore ? activeMore.label : "More";
  bar.querySelector("#panelMoreBtn")?.setAttribute("aria-selected", String(Boolean(activeMore)));
}

function switchPanel(panelId) {
  activePanelId = panelId;
  panelTabs.forEach(tab => {
    if (tab.el) {
      tab.el.classList.toggle("hidden", tab.id !== panelId);
      tab.el.classList.toggle("block", tab.id === panelId);
    }
  });
  renderPanelTabs();
}

function switchLeftTab(tab) {
  const script = document.getElementById("leftScriptSection");
  const run = document.getElementById("leftRunSection");
  if (script) { script.classList.toggle("hidden", tab !== "script"); script.classList.toggle("flex", tab === "script"); }
  if (run) { run.classList.toggle("hidden", tab !== "run"); run.classList.toggle("flex", tab === "run"); }
  document.querySelectorAll("#leftTabBar [data-left-tab]").forEach(btn => {
    btn.setAttribute("aria-selected", String(btn.dataset.leftTab === tab));
  });
}

document.querySelectorAll("#leftTabBar [data-left-tab]").forEach(btn => {
  btn.addEventListener("click", () => switchLeftTab(btn.dataset.leftTab));
});

renderFileTree(els.fileTree, null, { activePath: null, onOpenFile: openDoc });
renderTabs();
renderPanelTabs();

// Initialize panels
createStepList(els.stepList, { onSelect: (step) => void revealStep(step) });
createSnapshotPanel(els.snapshotPanel);
createParameterPanel(els.parameterPanel);
createLogPanel(els.logPanel, {
  // Klik lokasi di log: buka file-nya dan lompat ke baris itu (file harus bagian dari script)
  onOpenLocation: (file, line) => {
    const project = store.get().project;
    const match = project?.files.find((f) => f.path === file || f.path.toLowerCase() === file.toLowerCase());
    if (match) void navigateTo(match.path, line);
  },
});
createTransactionsPanel(els.transactionsPanel, {
  // Klik transaksi: step pertamanya yang gagal, atau step terakhirnya
  onSelect: (name) => {
    const steps = (store.get().currentRun?.steps ?? []).filter((step) => (step.transaction || "No Transaction") === name);
    const step = steps.find((candidate) => candidate.error) ?? steps[steps.length - 1];
    if (step) showStepAfterRun(step);
  },
});
createToolboxPanel(els.toolboxPanel);
const searchPanelApi = createSearchPanel(els.searchPanel);
createOutlinePanel(els.outlinePanel, {
  onNavigate: (path, line) => navigateTo(path, line),
});
if (els.actionList) {
  createActionPanel(els.actionList, {
    onReload: async (scriptPath) => {
      try {
        const fresh = await openProject(scriptPath);
        store.set({ project: fresh });
        renderFileTree(els.fileTree, fresh, { activePath: store.get().activePath, onOpenFile: openDoc });
      } catch (e) {
        store.set({ health: "error", status: `Reload failed: ${messageOf(e)}` });
      }
    },
    onActiveChange: () => {},
  });
  els.addActionBtn?.addEventListener("click", () => void handleAddAction());
}
createToolsPanel(els.toolsPanel, {
  getActiveDoc: () => {
    const { activePath } = store.get();
    return activePath && docs.has(activePath) ? { path: activePath, text: editor.getValue() } : null;
  },
  applyToActiveDoc: (text) => {
    if (!store.get().activePath) return "No file is open in the editor.";
    return editor.replaceContent(text) ? null : "The editor is read-only while a run is in progress.";
  },
});

// Wire search panel ↔ editor
searchPanelApi.setGoToHandler(async (file, line, from, to) => {
  if (file && file !== store.get().activePath) {
    await navigateTo(file, line);
  } else {
    editor.goToPosition(from, to);
  }
});
searchPanelApi.setRunHandler(async (text, opts, scope) => {
  if (scope === "project") return projectSearch(text, opts);
  const matches = editor.findAll(text, { ...opts, scope });
  const activePath = store.get().activePath ?? "";
  return matches.map(m => ({ ...m, file: activePath }));
});
editor.setFindAllHandler(async (matches, query, { scope, caseSensitive, useRegexp } = {}) => {
  let allMatches;
  if (scope === "project") {
    allMatches = await projectSearch(query, { caseSensitive: caseSensitive ?? false, useRegexp: useRegexp ?? false });
  } else {
    const activePath = store.get().activePath ?? "";
    allMatches = matches.map(m => ({ ...m, file: activePath }));
  }
  searchPanelApi.populate(allMatches, query);
  switchPanel("search");
});

// Escape menutup menu tab editor
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && isModeActive("vugen")) document.querySelector("#tabMenu")?.remove();
});

// Simpan project path sebelum HMR full-reload (mis. akibat WebSocket reconnect atau file change)
const _restorePath = sessionStorage.getItem('vugen_restore_path');
if (_restorePath) sessionStorage.removeItem('vugen_restore_path');
import.meta.hot?.on('vite:beforeFullReload', () => {
  const p = store.get().project?.path ?? els.scriptPath?.value;
  if (p) sessionStorage.setItem('vugen_restore_path', p);
});

// Login / pilih profile ditangani shell (src/main.js) sebelum modul ini dimuat.
// Auto-restore project path setelah reload (mis. HMR reconnect)
if (_restorePath) {
  if (els.scriptPath) els.scriptPath.value = _restorePath;
  // Ditunda sampai seluruh modul selesai dievaluasi (openProjectPath memakai const di bawah).
  queueMicrotask(() => void openProjectPath(_restorePath));
}

void checkHealth();

function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}

function buildMatchesInText(content, query, { caseSensitive, useRegexp }) {
  if (!query) return [];
  let re;
  try {
    const esc = useRegexp ? query : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    re = new RegExp(esc, caseSensitive ? "g" : "gi");
  } catch { return []; }
  const lines = content.split("\n");
  const lineOffsets = [0];
  for (const line of lines) lineOffsets.push(lineOffsets[lineOffsets.length - 1] + line.length + 1);
  const result = [];
  let m;
  while ((m = re.exec(content)) !== null) {
    let lo = 0, hi = lineOffsets.length - 2;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lineOffsets[mid] <= m.index) lo = mid; else hi = mid - 1; }
    result.push({ from: m.index, to: m.index + m[0].length, line: lo + 1, lineText: lines[lo], colStart: m.index - lineOffsets[lo], colEnd: m.index - lineOffsets[lo] + m[0].length });
    if (m[0].length === 0) re.lastIndex++;
  }
  return result;
}

/** Read-only cache for files fetched during project search (cleared on project open) */
const searchCache = new Map();

async function projectSearch(query, opts) {
  const project = store.get().project;
  if (!project || !query) return [];
  const contents = await Promise.all(project.files.map(async (f) => {
    try {
      if (docs.has(f.path)) return { path: f.path, text: docs.get(f.path).text };
      if (searchCache.has(f.path)) return { path: f.path, text: searchCache.get(f.path) };
      const text = (await readFile(project.path, f.path)).text;
      searchCache.set(f.path, text);
      return { path: f.path, text };
    } catch { return null; }
  }));
  const results = [];
  for (const c of contents) {
    if (!c) continue;
    for (const m of buildMatchesInText(c.text, query, opts)) results.push({ ...m, file: c.path });
  }
  return results;
}

async function checkHealth() {
  try {
    const { ok } = await getHealth();
    store.set(
      ok
        ? { health: "ok", status: "API ready. Enter a script folder path and click Open, or use Browse." }
        : { health: "warn", status: "API returned an unexpected response" },
    );
  } catch (error) {
    store.set({ health: "error", status: `API not ready: ${messageOf(error)}` });
  }
}

/**
 * @param {string} path
 */
function refreshCompletions() {
  const project = store.get().project;
  const paramNames = project ? project.parameters.map((p) => p.name) : [];
  const varNames = extractSymbols([...docs.values()].map((d) => d.text));
  editor.setCompletions(paramNames, varNames);
}

/**
 * Pesan status setelah script dibuka, dalam bahasa biasa; peringatan lengkap di tooltip.
 * @param {any} project
 */
function openedStatus(project) {
  const files = `${project.files.length} file${project.files.length === 1 ? "" : "s"}`;
  const fromConfig = project.runLogic.source === "config";
  const order = fromConfig ? "run order from script" : "default run order";
  const count = project.warnings.length;
  const status = `Opened · ${files} · ${order}${count > 0 ? ` · ${count} warning${count === 1 ? "" : "s"}` : ""}`;
  const orderDetail = fromConfig
    ? `Run order is read from ${project.runLogic.configFile ?? "default.usp"}.`
    : "No run logic file found: actions run in the default order (vuser_init → Action → vuser_end).";
  const text = [status, orderDetail, ...project.warnings.map((warning) => `⚠ ${warning}`)].join("\n");
  return { status, statusDetail: { status, text } };
}

async function openProjectPath(path) {
  // Membuka script lain membuang semua tab: tanyakan dulu file yang belum disimpan
  if (!(await confirmUnsaved(dirtyPaths(), "Discard changes"))) {
    store.set({ status: "Open cancelled: unsaved changes were kept." });
    return;
  }
  store.set({ health: "checking", status: `Opening ${path}…` });
  showOpeningDialog(path);

  try {
    const project = await openProject(path);
    completeOpeningDialog();
    rememberRecent(project.path);
    docs.clear();
    searchCache.clear();
    eventSource?.close();
    eventSource = null;
    store.set({
      project,
      activePath: null,
      currentRunId: null,
      currentRun: null,
      selectedStep: null,
      selectedIteration: 1,
      isRunning: false,
      isPaused: false,
      pendingStep: null,
      liveAt: null,
      logCount: 0,
      health: project.warnings.length > 0 ? "warn" : "ok",
      ...openedStatus(project),
    });

    editor.setDoc("");
    applyRuntimeSettings(project.runtimeSettings);
    refreshCompletions();
    if (paramsSectionBtn) paramsSectionBtn.hidden = false;
    if (els.actionSection) els.actionSection.hidden = false;
    renderFileTree(els.fileTree, project, { activePath: null, onOpenFile: openDoc });
    renderTabs();

    const first = project.actions[0]?.file ?? project.files.find((file) => file.ext === ".c")?.path;
    if (first) await openDoc(first);
  } catch (error) {
    failOpeningDialog(messageOf(error));
    store.set({ health: "error", status: `Failed to open folder: ${messageOf(error)}` });
  }
}

/**
 * @param {string} path
 */
async function openDoc(path) {
  const project = store.get().project;
  if (!project) return;

  if (!docs.has(path)) {
    try {
      const file = await readFile(project.path, path);
      docs.set(path, { text: file.text, saved: file.text, mtimeMs: file.mtimeMs });
    } catch (error) {
      store.set({ health: "error", status: `Failed to open ${path}: ${messageOf(error)}` });
      return;
    }
  }

  activateDoc(path);
}

/**
 * @param {string} path
 */
function activateDoc(path) {
  const doc = docs.get(path);
  if (!doc) return;

  // Save cursor+scroll of the file we're leaving
  const { activePath: prevPath } = store.get();
  if (prevPath && prevPath !== path && docs.has(prevPath)) {
    docs.get(prevPath).viewState = editor.getViewState();
  }

  store.set({ activePath: path });
  editor.setDoc(doc.text);
  editor.setBreakpoints(breakpoints.get(path) ?? new Set());
  if (doc.viewState) editor.restoreViewState(doc.viewState);
  refreshCompletions();
  editor.focus();
  renderTabs();
  updateFileTreeActive(path);

  // Re-apply or clear pending/live highlight for the newly active file
  const { pendingStep: pending, liveAt: live } = store.get();
  if (pending && pending.file === path && pending.line) {
    editor.highlightPendingLine(pending.line);
  } else if (live && live.file === path && live.line) {
    editor.highlightPendingLine(live.line);
  } else {
    editor.highlightPendingLine(null);
  }
}

/** Simpan pengaturan parameter ke .prm lalu muat ulang project (nilai terbaru dibaca dari disk). */
async function changeParameter(name, changes) {
  const { project } = store.get();
  if (!project) return;
  try {
    await saveParameterSetting({ path: project.path, name, changes });
    const fresh = await openProject(project.path);
    store.set({ project: fresh, health: "ok", status: `Saved settings for {${name}}` });
  } catch (error) {
    store.set({ health: "error", status: `Failed to update {${name}}: ${messageOf(error)}` });
    throw error;
  }
}

async function saveActive() {
  const { project, activePath } = store.get();
  const doc = activePath ? docs.get(activePath) : null;
  if (!project || !activePath || !doc) return;

  const text = editor.getValue();
  if (text === doc.saved) {
    store.set({ status: `No changes in ${activePath}.` });
    return;
  }

  try {
    const result = await persistDoc(activePath, text);
    if (!result) return;
    store.set({
      health: "ok",
      status: `Saved: ${result.path} · ${result.size} bytes · ${String(result.eol).toUpperCase()} · ${result.encoding}`,
    });
  } catch (error) {
    store.set({ health: "error", status: `Failed to save ${activePath}: ${messageOf(error)}` });
  }
}

/**
 * Simpan satu file yang terbuka. Bila file di server sudah diubah orang lain sejak dibuka (409),
 * user memilih: timpa, muat ulang dari server (perubahan sendiri dibuang), atau batal.
 * Mengembalikan hasil Save, atau null bila tidak jadi disimpan.
 *
 * @param {string} path
 * @param {string} text
 */
async function persistDoc(path, text) {
  const { project } = store.get();
  const doc = docs.get(path);
  if (!project || !doc) return null;
  const done = (result) => {
    doc.text = text;
    doc.saved = text;
    doc.mtimeMs = result.mtimeMs;
    renderTabs();
    return result;
  };
  try {
    return done(await saveFile({ path: project.path, file: path, text, baseMtimeMs: doc.mtimeMs }));
  } catch (error) {
    if (/** @type {any} */ (error).status !== 409) throw error;
    const choice = await choose({
      title: "File changed on the server",
      message: `${messageOf(error)}\n\nSomeone else probably saved it. Overwrite replaces their version with yours; Reload discards your changes and shows theirs. A backup of the replaced file is always kept.`,
      buttons: [
        { label: "Cancel", value: "cancel" },
        { label: "Reload from server", value: "reload" },
        { label: "Overwrite", value: "overwrite", variant: "danger" },
      ],
    });
    if (choice === "overwrite") return done(await saveFile({ path: project.path, file: path, text, force: true }));
    if (choice === "reload") {
      const file = await readFile(project.path, path);
      doc.text = file.text;
      doc.saved = file.text;
      doc.mtimeMs = file.mtimeMs;
      if (store.get().activePath === path) editor.setDoc(file.text);
      renderTabs();
      store.set({ health: "ok", status: `Reloaded ${path} from the server.` });
    } else {
      store.set({ status: `Not saved: ${path} changed on the server.` });
    }
    return null;
  }
}

/** Update only the active highlight in the file tree without rebuilding DOM */
function updateFileTreeActive(activePath) {
  els.fileTree.querySelectorAll("button[data-path]").forEach((btn) => {
    const isActive = btn.dataset.path === activePath;
    btn.classList.toggle("bg-selected", isActive);
    btn.classList.toggle("text-fg", isActive);
    btn.classList.toggle("text-fg-subtle", !isActive);
    btn.classList.toggle("hover:bg-raised", !isActive);
  });
}

function renderTabs() {
  const activePath = store.get().activePath;
  const tabItems = [...docs.entries()].map(([path, doc]) => {
    const active = path === activePath;
    const item = document.createElement("div");
    item.className = `flex items-center rounded-[3px] font-mono text-[11.5px] ${
      active ? "bg-selected text-fg" : "text-fg-subtle hover:bg-raised"
    }`;

    const label = document.createElement("button");
    label.type = "button";
    label.className = "flex items-center gap-1.5 px-2.5 py-1 max-w-[160px] truncate";
    label.title = path;
    label.dataset.path = path;

    const labelText = document.createElement("span");
    labelText.className = "truncate";
    labelText.textContent = path.split("/").pop() ?? path;
    label.append(labelText);

    if (doc.text !== doc.saved) {
      const dot = document.createElement("span");
      dot.className = "text-accent shrink-0";
      dot.textContent = "●";
      dot.title = "Unsaved";
      label.append(dot);
    }

    label.addEventListener("click", () => activateDoc(path));

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "flex items-center justify-center w-5 h-5 mr-0.5 rounded text-dim hover:text-fg hover:bg-raised";
    closeBtn.title = "Close tab";
    closeBtn.innerHTML = `<svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor"><path d="M1 1l8 8M9 1l-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`;
    closeBtn.addEventListener("click", (e) => { e.stopPropagation(); closeDoc(path); });

    item.append(label, closeBtn);
    return item;
  });

  // Container kiri: tabs scrollable
  const tabsArea = document.createElement("div");
  tabsArea.className = "flex min-w-0 flex-1 items-center gap-1 overflow-x-auto";
  tabsArea.append(...tabItems);

  // Container kanan: action buttons — selalu terlihat
  const actionsArea = document.createElement("div");
  actionsArea.className = "flex shrink-0 items-center border-l border-line pl-1";

  const wrapBtn = document.createElement("button");
  wrapBtn.type = "button";
  wrapBtn.title = wordWrapEnabled ? "Disable word wrap" : "Enable word wrap";
  wrapBtn.className = `flex items-center gap-1 rounded px-2 py-1 text-[11px] font-sans transition-colors ${
    wordWrapEnabled ? "text-accent bg-raised" : "text-dim hover:text-fg-subtle"
  }`;
  wrapBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M2 4h12M2 8h8a2 2 0 0 1 0 4H8m2 0-2 2m2-2-2-2"/></svg><span>Wrap</span>`;
  wrapBtn.addEventListener("click", () => {
    wordWrapEnabled = !wordWrapEnabled;
    localStorage.setItem("vugen-web:wordWrap", String(wordWrapEnabled));
    editor.setWordWrap(wordWrapEnabled);
    renderTabs();
  });

  const beautifyBtn = document.createElement("button");
  beautifyBtn.type = "button";
  beautifyBtn.title = "Beautify (Shift+Alt+F)";
  beautifyBtn.className = "flex items-center gap-1 rounded px-2 py-1 text-[11px] font-sans text-dim hover:text-fg-subtle transition-colors";
  beautifyBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4h3M7 4h7M2 8h7M11 8h3M2 12h5M9 12h5"/></svg><span>Beautify</span>`;
  beautifyBtn.addEventListener("click", () => {
    editor.beautify();
    syncActiveDoc();
  });

  // Menu ⋯ — Close All / Close All But This
  const menuBtn = document.createElement("button");
  menuBtn.type = "button";
  menuBtn.title = "Tab actions";
  menuBtn.className = "flex items-center justify-center w-6 h-6 rounded text-dim hover:text-fg-subtle hover:bg-raised shrink-0";
  menuBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor"><circle cx="8" cy="2.5" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="8" cy="13.5" r="1.3"/></svg>`;
  menuBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    document.querySelector("#tabMenu")?.remove();
    const activePath = store.get().activePath;
    const menu = document.createElement("div");
    menu.id = "tabMenu";
    menu.className = "absolute z-50 min-w-[160px] rounded-[4px] border border-line-strong bg-surface py-1 shadow-[0_8px_24px_rgba(0,0,0,0.5)] text-[12px]";
    const rect = menuBtn.getBoundingClientRect();
    menu.style.cssText = `top:${rect.bottom + 4}px;right:${document.documentElement.clientWidth - rect.right}px;position:fixed`;
    const item = (label, disabled, fn) => {
      const el = document.createElement("button");
      el.type = "button";
      el.textContent = label;
      el.disabled = disabled;
      el.className = "w-full text-left px-3 py-1.5 hover:bg-raised text-fg disabled:opacity-40 disabled:cursor-not-allowed";
      if (!disabled) el.addEventListener("click", () => { menu.remove(); fn(); });
      return el;
    };
    menu.append(
      item("Close All", docs.size === 0, closeAllDocs),
      item("Close All But This", !activePath || docs.size <= 1, () => closeAllButDoc(activePath)),
    );
    document.body.append(menu);
    const closeMenu = () => { menu.remove(); document.removeEventListener("click", outsideClick, true); };
    const outsideClick = (ev) => { if (!menu.contains(ev.target)) closeMenu(); };
    document.addEventListener("click", outsideClick, true);
    menu.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") { ev.preventDefault(); closeMenu(); menuBtn.focus(); return; }
      if (ev.key === "Tab") {
        const items = [...menu.querySelectorAll("button:not([disabled])")];
        if (items.length === 0) return;
        const idx = items.indexOf(document.activeElement);
        if (ev.shiftKey ? idx <= 0 : idx >= items.length - 1) { ev.preventDefault(); items[ev.shiftKey ? items.length - 1 : 0].focus(); }
      }
    });
    const firstBtn = menu.querySelector("button:not([disabled])");
    if (firstBtn) firstBtn.focus();
  });

  actionsArea.append(wrapBtn, beautifyBtn, menuBtn);
  els.tabBar.replaceChildren(tabsArea, actionsArea);
}

/** File terbuka yang punya perubahan belum disimpan */
function dirtyPaths() {
  return [...docs.entries()].filter(([, doc]) => doc.text !== doc.saved).map(([path]) => path);
}

/**
 * Simpan beberapa file (konflik 409 ditangani persistDoc). false bila ada yang batal/gagal.
 * @param {string[]} paths
 */
async function saveDocs(paths) {
  for (const path of paths) {
    const doc = docs.get(path);
    if (!doc || doc.text === doc.saved) continue;
    try {
      if (!(await persistDoc(path, doc.text))) return false;
    } catch (error) {
      store.set({ health: "error", status: `Failed to save ${path}: ${messageOf(error)}` });
      return false;
    }
  }
  return true;
}

/**
 * Tanya user soal file yang belum disimpan: Save (simpan dulu), Discard (buang), atau Cancel.
 * @param {string[]} paths file yang belum disimpan
 * @param {string} discardLabel label tombol buang, mis. "Close without saving"
 * @returns {Promise<boolean>} true bila boleh lanjut
 */
async function confirmUnsaved(paths, discardLabel) {
  if (paths.length === 0) return true;
  const names = paths.map((path) => path.split("/").pop());
  const choice = await choose({
    title: "Unsaved changes",
    message: paths.length === 1
      ? `"${names[0]}" has unsaved changes.`
      : `${paths.length} files have unsaved changes: ${names.join(", ")}.`,
    buttons: [
      { label: "Cancel", value: "cancel" },
      { label: discardLabel, value: "discard", variant: "danger" },
      { label: paths.length === 1 ? "Save" : "Save all", value: "save", variant: "primary" },
    ],
  });
  if (choice === "discard") return true;
  if (choice === "save") return saveDocs(paths);
  return false;
}

/** Tutup tab. Konfirmasi bila ada perubahan yang belum disimpan. */
async function closeDoc(path) {
  const doc = docs.get(path);
  if (!doc) return;
  if (doc.text !== doc.saved && !(await confirmUnsaved([path], "Close without saving"))) return;
  docs.delete(path);
  const remaining = [...docs.keys()];
  const next = remaining[remaining.length - 1] ?? null;
  if (next) {
    activateDoc(next);
  } else {
    store.set({ activePath: null });
    editor.setDoc("");
    renderTabs();
  }
}

/** Tutup semua tab (konfirmasi jika ada yang belum disimpan). */
async function closeAllDocs() {
  if (!(await confirmUnsaved(dirtyPaths(), "Close without saving"))) return;
  docs.clear();
  store.set({ activePath: null });
  editor.setDoc("");
  renderTabs();
}

/** Tutup semua tab kecuali `keepPath`. */
async function closeAllButDoc(keepPath) {
  if (!(await confirmUnsaved(dirtyPaths().filter((path) => path !== keepPath), "Close without saving"))) return;
  for (const path of [...docs.keys()]) {
    if (path !== keepPath) docs.delete(path);
  }
  activateDoc(keepPath);
}

function syncActiveDoc() {
  const activePath = store.get().activePath;
  const doc = activePath ? docs.get(activePath) : null;
  if (!doc) return;
  const wasDirty = doc.text !== doc.saved;
  doc.text = editor.getValue();
  if ((doc.text !== doc.saved) !== wasDirty) renderTabs();
}

/** Start run flow with SSE */
async function startRunFlow(options) {
  const { project, activePath } = store.get();
  if (!project) return;

  // Simpan SEMUA file yang belum disimpan (bukan hanya tab aktif), seperti VuGen sebelum replay:
  // run membaca file dari disk. Konflik yang dibatalkan / gagal simpan: run tidak dijalankan.
  if (activePath) syncActiveDoc();
  const unsaved = dirtyPaths();
  if (unsaved.length > 0 && !(await saveDocs(unsaved))) {
    store.set({ health: "error", status: "Run cancelled: not all changes could be saved." });
    return;
  }

  try {
    switchLeftTab("run");
    store.set({ isRunning: true, liveAt: null, pendingStep: null, isPaused: false, status: "Starting run…" });

    const bpList = [];
    for (const [file, lines] of breakpoints) {
      const text = docs.get(file)?.text;
      for (const line of lines) bpList.push({ file, line: text ? statementStartLine(text, line) : line });
    }
    options.breakpoints = bpList;
    const activeActions = getActiveActions();
    if (activeActions) options.actions = activeActions;

    const { runId } = await startRun(project.path, options);
    store.set({
      currentRunId: runId,
      currentRun: { runId, scriptPath: project.path, options: { iterations: options.iterations }, steps: [], transactions: [], log: [] },
      selectedStep: null,
      selectedIteration: 1,
    });

    // Connect SSE
    eventSource = await getRunEvents(runId, project.path, (event) => handleRunEvent(event, runId, project.path));
  } catch (error) {
    store.set({ isRunning: false, health: "error", status: `Failed to start run: ${messageOf(error)}` });
  }
}

/** Handle SSE events */
function handleRunEvent(event, runId, scriptPath) {
  const { type, data, ts } = event;
  const state = store.get();

  switch (type) {
    case "started":
      store.set({ status: `Run started: ${runId}` });
      break;

    case "iterationStart":
      store.set({ status: `Iteration ${data.iteration} ${data.action}…` });
      break;

    case "iterationEnd":
      store.set({ status: `Iteration ${data.iteration} ${data.action} ${data.status}` });
      break;

    case "stepPending":
      store.set({ pendingStep: data });
      break;

    case "lineAt":
      // Run tidak membuka tab baru saat pindah file; penanda baris hanya tampil bila file itu
      // sedang dibuka user (lihat activateDoc). Tab hanya dibuka saat run berhenti di breakpoint.
      store.set({ liveAt: data });
      break;

    case "step": {
      if (state.currentRun) {
        (state.currentRun.steps ??= []).push(data);
        store.set({
          pendingStep: null,
          isPaused: false,
          stepCount: state.currentRun.steps.length,
          status: `Step ${data.seq}: ${data.type} ${data.name} → ${data.response?.status || "?"}`,
        });
      }
      break;
    }

    case "log": {
      // Mutate log array langsung (hindari O(n²) spread); sinyal murah via logCount
      if (state.currentRun) {
        (state.currentRun.log ??= []).push({ ...data, ts: data.ts || ts });
        store.set({ logCount: state.currentRun.log.length });
      }
      break;
    }

    case "transaction": {
      if (state.currentRun) {
        (state.currentRun.transactions ??= []).push(data);
        store.set({ txCount: state.currentRun.transactions.length });
      }
      break;
    }

    case "paused":
      store.set({ isPaused: true, status: `Paused at ${data.file}:${data.line}` });
      if (data.file) openDoc(data.file).then(() => {
        if (data.line) editor.highlightPendingLine(data.line);
      }).catch(() => {});
      break;

    case "done": {
      const doneRun = state.currentRun && data.params
        ? { ...state.currentRun, params: data.params }
        : state.currentRun;
      store.set({ isRunning: false, isPaused: false, pendingStep: null, liveAt: null, currentRun: doneRun, health: data.status === "passed" ? "ok" : data.status === "failed" ? "error" : "warn", status: `Run complete: ${data.status}` });
      // Tutup SSE dulu, baru fetch run.json — hindari race di beberapa browser
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }
      void fetchRunResult(runId, scriptPath);
      break;
    }

    case "stopped":
      // Event "done" menyusul (setelah run.json tersimpan) dan menutup stream.
      store.set({ liveAt: null, isPaused: false, status: `Run stopped: ${data.reason}` });
      break;

    case "error":
      store.set({ health: "error", status: `Error: ${data.message}` });
      break;
  }
}

/**
 * Pesan status setelah run selesai: hasil, penyebab gagal (bila ada), jumlah request, durasi.
 * Bila gagal, pill status bisa diklik untuk menampilkan step penyebabnya.
 * @param {any} run
 */
function runDoneStatus(run) {
  const steps = run.steps ?? [];
  const duration = run.durationMs >= 1000 ? `${(run.durationMs / 1000).toFixed(1)}s` : formatMs(run.durationMs);
  const summary = `${steps.length} request${steps.length === 1 ? "" : "s"} · ${duration}`;
  if (run.status !== "failed") {
    return { health: run.status === "passed" ? "ok" : "warn", status: `Run ${run.status} · ${summary}`, statusDetail: null };
  }
  const failure = runFailure(run);
  const status = failure ? `Run failed: ${failure.text}` : `Run failed · ${summary}`;
  const focus = focusStepAfterRun(run);
  const text = `${status}\n${summary}${focus ? "\nClick to show the step that failed." : ""}`;
  return { health: "error", status, statusDetail: { status, text, ...(focus ? { focus } : {}) } };
}

/** Fetch full run result after completion */
async function fetchRunResult(runId, scriptPath) {
  try {
    const run = await getRun(runId, scriptPath);
    store.set({ currentRun: { ...run, scriptPath }, ...runDoneStatus(run) });
    // Seperti VuGen setelah replay: langsung tampilkan step yang gagal (atau step terakhir)
    const focus = focusStepAfterRun(run);
    if (focus) showStepAfterRun(focus);
  } catch (error) {
    store.set({ health: "error", status: `Failed to fetch run result: ${messageOf(error)}` });
  }
}

els.resumeBtn.addEventListener("click", () => void resumeRunFlow());

async function resumeRunFlow() {
  const { currentRunId, isPaused } = store.get();
  if (!currentRunId || !isPaused) return;
  els.resumeBtn.disabled = true;
  try {
    await resumeRun(currentRunId);
    store.set({ isPaused: false, status: "Resuming…" });
  } catch (error) {
    store.set({ health: "error", status: `Failed to resume: ${messageOf(error)}` });
  }
}

/** Stop run */
async function stopRunFlow() {
  const { currentRunId, project } = store.get();
  if (!currentRunId || !project) return;

  try {
    await stopRun(currentRunId);
    // Stream SSE tetap terbuka: event "stopped" lalu "done" mengakhiri run dan memuat run.json.
    store.set({ status: "Stopping run…" });
  } catch (error) {
    store.set({ isRunning: false, health: "error", status: `Failed to stop run: ${messageOf(error)}` });
    eventSource?.close();
    eventSource = null;
  }
}