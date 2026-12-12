/**
 * src/components/stepList.js — Daftar step hasil run + selector iterasi.
 *
 * Fitur:
 * - Tampil step live saat run berjalan (via SSE)
 * - Selector grup: vuser_init, Iterasi 1..N, vuser_end (step init/end tidak bercampur
 *   dengan Action iterasi 1, lihat utils/steps.js)
 * - Transaksi dikelompokkan per grup, masing-masing bisa expand/collapse; status Fail terlihat
 * - Klik step → store.selectedStep + callback `onSelect` (main.js membuka file & lompat ke baris)
 *
 * State pilihan (grup/iterasi terpilih, step terpilih) hanya ada di store.
 */

import { getStore, subscribe } from "../store.js";
import { escapeHtml } from "../../shared/html.js";
import { availableGroups, endpointParts, focusStepAfterRun, formatMs, groupLabel, passFailLabel, runFailure, shortPath, stepGroupOf } from "../utils/steps.js";

/** @type {HTMLElement|null} */
let root = null;
/** @type {HTMLSelectElement|null} */
let groupSelect = null;
/** @type {HTMLElement|null} */
let stepListEl = null;
/** @type {HTMLElement|null} */
let resultBanner = null;
/** @type {HTMLButtonElement|null} */
let collapseAllBtn = null;
/** @type {HTMLButtonElement|null} */
let expandAllBtn = null;
/** @type {Set<string>} nama transaksi yang ditutup user (default semua tertutup; state tampilan lokal) */
const collapsedTransactions = new Set();
/** @type {Set<string>} transaksi yang sudah pernah muncul di run ini; baru → auto-collapse */
const seenTransactions = new Set();
/** runId run terakhir yang dirender; berubah = reset seenTransactions */
let seenRunId = "";
/** runId run selesai yang transaksi gagalnya sudah dibuka otomatis (sekali per run) */
let expandedFailuresRunId = "";
/** @type {Function|null} */
let unsubscribe = null;
/** @type {((step: Object) => void)|null} */
let onSelectStep = null;
/** Kunci render terakhir; render ulang hanya bila datanya berubah */
let lastRenderKey = "";
/** State for incremental append: { runId, group, stepCount, collapsedKey } */
let lastIncremental = { runId: "", group: "", stepCount: 0, collapsedKey: "" };

/** Step dianggap OK bila tanpa error dan response < 400 */
function isOk(step) {
  return !step.error && step.response?.status > 0 && step.response.status < 400;
}

/** Ikon + warna untuk satu step (Fail = merah) */
function stepStyle(step) {
  if (step.error) return { icon: "✗", color: "text-danger" };
  const status = step.response?.status;
  if (status >= 200 && status < 300) return { icon: "✓", color: "text-ok" };
  if (status >= 300 && status < 400) return { icon: "→", color: "text-muted" };
  return { icon: "⚠", color: "text-warn" };
}

/** Grup-grup yang punya masalah (step error / transaksi Fail), untuk tanda ✗ di selector */
function failedGroups(run, runLogic) {
  const failed = new Set();
  for (const step of run.steps ?? []) if (step.error) failed.add(stepGroupOf(step, runLogic));
  for (const tx of run.transactions ?? []) if (tx.status === "Fail") failed.add(tx.iteration);
  return failed;
}

/** Perbarui opsi selector grup tanpa mengubah pilihan di store */
function updateGroupSelector(state) {
  if (!groupSelect) return;
  const run = state.currentRun;
  const runLogic = state.project?.runLogic;
  const steps = run?.steps ?? [];
  const groups = availableGroups(steps, run?.options?.iterations ?? 1, runLogic);
  const failed = run ? failedGroups(run, runLogic) : new Set();

  groupSelect.replaceChildren(
    ...groups.map((group) => {
      const option = document.createElement("option");
      option.value = String(group);
      option.textContent = `${groupLabel(group)}${failed.has(group) ? " ✗" : ""}`;
      return option;
    }),
  );
  groupSelect.value = String(state.selectedIteration);
}

/** Render baris pending (request sedang berlangsung) */
function renderPendingRow(pending) {
  if (!pending) return "";
  const { method, url, name, transaction } = pending;
  let path = url || "";
  try { path = new URL(url).pathname; } catch { /* keep as-is */ }
  const parts = path.split("/").filter(Boolean);
  const short = parts.length > 2 ? "…/" + parts.slice(-2).join("/") : path;
  const txLabel = transaction ? escapeHtml(transaction) : "No Transaction";
  const methodLabel = method ? escapeHtml(method) : "";
  return `
    <div class="pending-step-section mt-2 first:mt-1">
      <div class="tx-header flex items-center gap-2 px-3 py-1.5 bg-surface">
        <span class="w-3 shrink-0 text-center text-[12px] text-muted">▾</span>
        <span class="min-w-0 flex-1 truncate font-sans font-semibold text-muted">${txLabel}</span>
        <span class="text-[10px] text-dim italic">running…</span>
      </div>
      <div class="border-l-2 border-accent py-1 pl-[18px] pr-3 bg-raised">
        <div class="flex min-w-0 items-center gap-2">
          <span class="w-3 shrink-0 text-center text-[10px] text-accent animate-spin" style="display:inline-block">⟳</span>
          <span class="step-number shrink-0 text-[10px] tabular-nums text-dim">#${escapeHtml(String(pending.seq))}</span>
          ${methodLabel ? `<span class="w-9 shrink-0 text-center text-[10px] text-accent">${methodLabel}</span>` : ""}
          <span class="min-w-0 flex-1 truncate text-accent text-[12px]">${escapeHtml(short || name || "…")}</span>
          <span class="shrink-0 text-[11px] text-dim italic animate-pulse">pending</span>
        </div>
      </div>
    </div>
  `;
}

/** HTML for a single step row */
function stepHtml(step, selectedSeq) {
  const { icon, color } = stepStyle(step);
  const { method, path } = endpointParts(step);
  const selected = step.seq === selectedSeq;
  const detail = `${step.name} · ${method} ${path} · #${step.seq} ${step.type} · ${step.response?.status || "-"} · ${formatMs(step.timing?.durationMs)} · ${step.file}:${step.line}`;
  return `
    <div class="step-item cursor-pointer border-l-2 py-1 pl-[18px] pr-3 ${selected ? "border-accent bg-raised text-fg" : "border-transparent text-fg-subtle hover:bg-surface"}"
         data-seq="${escapeHtml(step.seq)}"
         title="${escapeHtml(detail)}">
      <div class="flex min-w-0 items-center gap-2">
        <span class="w-3 shrink-0 text-center text-[10px] ${color}">${icon}</span>
        <span class="step-number shrink-0 text-[10px] tabular-nums text-dim">#${escapeHtml(step.seq)}</span>
        ${method ? `<span class="step-method w-9 shrink-0 text-center text-[10px] text-muted">${escapeHtml(method)}</span>` : ""}
        <span class="step-endpoint min-w-0 flex-1 truncate">${escapeHtml(shortPath(path))}</span>
        <span class="step-duration w-14 shrink-0 text-right text-[11px] tabular-nums text-muted">${escapeHtml(formatMs(step.timing?.durationMs))}</span>
      </div>
      ${step.error ? `<div class="step-error break-words pl-[20px] pt-0.5 text-[11px] text-danger [overflow-wrap:anywhere]">${escapeHtml(step.error)}</div>` : ""}
    </div>`;
}

/** HTML for a full transaction section */
function txSectionHtml(txName, txSteps, run, selectedSeq) {
  const isExpanded = !collapsedTransactions.has(txName);
  const duration = txSteps.reduce((sum, s) => sum + (s.timing?.durationMs || 0), 0);
  const okCount = txSteps.filter(isOk).length;
  const txResult = (run.transactions ?? []).find((tx) => tx.name === txName && tx.iteration === txSteps[0].iteration);
  const txFailed = txResult?.status === "Fail" || okCount < txSteps.length;
  const txTitle = `${txName}${txResult ? ` — ${txResult.status}` : ""} · ${txSteps.length} API`;
  return `
    <div class="tx-section mt-2 first:mt-1" data-tx-section="${escapeHtml(txName)}">
      <div class="tx-header flex cursor-pointer select-none items-center gap-2 px-3 py-1.5 hover:bg-surface"
           data-tx="${escapeHtml(txName)}" title="${escapeHtml(txTitle)}">
        <span class="tx-toggle w-3 shrink-0 text-center text-[12px] leading-none text-muted" aria-expanded="${isExpanded}">${isExpanded ? "▾" : "▸"}</span>
        <span class="tx-name min-w-0 flex-1 truncate font-sans font-semibold ${txFailed ? "text-danger" : "text-fg"}">${escapeHtml(txName)}</span>
        <span class="shrink-0 text-[11px] tabular-nums ${txFailed ? "text-danger" : "text-ok"}">${passFailLabel(okCount, txSteps.length)}</span>
        <span class="tx-duration w-14 shrink-0 text-right text-[11px] tabular-nums text-muted">${escapeHtml(formatMs(duration))}</span>
      </div>
      <div class="tx-body ${isExpanded ? "" : "hidden"}" data-tx-body="${escapeHtml(txName)}">
        ${txSteps.map((s) => stepHtml(s, selectedSeq)).join("")}
      </div>
    </div>`;
}

/** Update tx-header stats (ok count, duration) in-place */
function updateTxHeader(sectionEl, txSteps, run) {
  const header = sectionEl.querySelector(".tx-header");
  if (!header) return;
  const okCount = txSteps.filter(isOk).length;
  const duration = txSteps.reduce((sum, s) => sum + (s.timing?.durationMs || 0), 0);
  const txName = header.dataset.tx;
  const txResult = (run.transactions ?? []).find((tx) => tx.name === txName && tx.iteration === txSteps[0].iteration);
  const txFailed = txResult?.status === "Fail" || okCount < txSteps.length;
  const txTitle = `${txName}${txResult ? ` — ${txResult.status}` : ""} · ${txSteps.length} API`;
  header.title = txTitle;
  const spans = header.querySelectorAll("span");
  // spans: [toggle, name, okCount, duration]
  if (spans[1]) spans[1].className = `tx-name min-w-0 flex-1 truncate font-sans font-semibold ${txFailed ? "text-danger" : "text-fg"}`;
  if (spans[2]) { spans[2].textContent = passFailLabel(okCount, txSteps.length); spans[2].className = `shrink-0 text-[11px] tabular-nums ${txFailed ? "text-danger" : "text-ok"}`; }
  if (spans[3]) spans[3].textContent = formatMs(duration);
}

/** Render daftar step yang dikelompokkan per transaksi */
function renderSteps(state) {
  if (!stepListEl) return;
  const run = state.currentRun;
  const pendingStep = state.pendingStep;
  if (!run || !run.steps) {
    lastIncremental = { runId: "", group: "", stepCount: 0, collapsedKey: "" };
    stepListEl.innerHTML = '<div class="px-3 py-2 text-[12px] text-dim">No steps yet — click Run to start</div>';
    if (pendingStep) stepListEl.innerHTML += renderPendingRow(pendingStep);
    return;
  }

  const runLogic = state.project?.runLogic;
  const group = state.selectedIteration;
  const steps = run.steps.filter((step) => stepGroupOf(step, runLogic) === group);

  // Run selesai: transaksi yang gagal dibuka sekali, supaya step penyebabnya langsung terlihat
  if (!state.isRunning && run.status && run.status !== "running" && (run.runId ?? "") !== expandedFailuresRunId) {
    expandedFailuresRunId = run.runId ?? "";
    for (const step of run.steps) {
      const txName = step.transaction || "No Transaction";
      seenTransactions.add(txName);
      if (!isOk(step)) collapsedTransactions.delete(txName);
    }
    for (const tx of run.transactions ?? []) if (tx.status === "Fail") collapsedTransactions.delete(tx.name);
  }

  if (steps.length === 0) {
    lastIncremental = { runId: "", group: "", stepCount: 0, collapsedKey: "" };
    stepListEl.innerHTML = `<div class="px-3 py-2 text-[12px] text-dim">No steps for ${escapeHtml(groupLabel(group))}</div>`;
    return;
  }

  // Group steps by transaction
  const txMap = new Map();
  for (const step of steps) {
    const tx = step.transaction || "No Transaction";
    if (!txMap.has(tx)) txMap.set(tx, []);
    txMap.get(tx).push(step);
  }

  // Transaksi baru yang belum pernah muncul di run ini → auto-collapse (default tertutup)
  const runId = run.runId ?? "";
  if (runId !== seenRunId) { seenRunId = runId; seenTransactions.clear(); }
  const finished = !state.isRunning && Boolean(run.status) && run.status !== "running";
  for (const [txName, txSteps] of txMap) {
    if (!seenTransactions.has(txName)) {
      seenTransactions.add(txName);
      // Run sudah selesai (mis. pindah iterasi): transaksi yang gagal tetap terbuka
      if (!(finished && txSteps.some((step) => !isOk(step)))) collapsedTransactions.add(txName);
    }
  }

  const selectedSeq = state.selectedStep?.seq;
  const collapsedKey = [...collapsedTransactions].join("|");

  // Incremental append: same run+group+collapse, only new steps added, no selection
  const canAppend = lastIncremental.runId === runId
    && lastIncremental.group === String(group)
    && lastIncremental.collapsedKey === collapsedKey
    && steps.length > lastIncremental.stepCount
    && lastIncremental.stepCount > 0
    && !selectedSeq;

  if (canAppend) {
    const newSteps = steps.slice(lastIncremental.stepCount);
    for (const step of newSteps) {
      const txName = step.transaction || "No Transaction";
      const txSteps = txMap.get(txName);
      let sectionEl = stepListEl.querySelector(`[data-tx-section="${CSS.escape(txName)}"]`);
      if (sectionEl) {
        const body = sectionEl.querySelector(`[data-tx-body="${CSS.escape(txName)}"]`);
        if (body) body.insertAdjacentHTML("beforeend", stepHtml(step, selectedSeq));
        updateTxHeader(sectionEl, txSteps, run);
      } else {
        const html = txSectionHtml(txName, txSteps, run, selectedSeq);
        const pendingEl = stepListEl.querySelector(".pending-step-section");
        if (pendingEl) pendingEl.insertAdjacentHTML("beforebegin", html);
        else stepListEl.insertAdjacentHTML("beforeend", html);
      }
    }
    // Replace pending row
    stepListEl.querySelector(".pending-step-section")?.remove();
    const pendingHtml = renderPendingRow(
      pendingStep && (pendingStep.iteration === group || (group === "init" && pendingStep.file?.includes("vuser_init")) || (group === "end" && pendingStep.file?.includes("vuser_end")))
        ? pendingStep : null
    );
    if (pendingHtml) stepListEl.insertAdjacentHTML("beforeend", pendingHtml);
    lastIncremental = { runId, group: String(group), stepCount: steps.length, collapsedKey };
    if (pendingStep) setTimeout(() => stepListEl?.querySelector(".pending-step-section")?.scrollIntoView({ block: "nearest" }), 0);
    return;
  }

  // Full rebuild
  stepListEl.innerHTML = Array.from(txMap.entries()).map(([txName, txSteps]) =>
    txSectionHtml(txName, txSteps, run, selectedSeq)
  ).join("") + renderPendingRow(
    pendingStep && (pendingStep.iteration === group || (group === "init" && pendingStep.file?.includes("vuser_init")) || (group === "end" && pendingStep.file?.includes("vuser_end")))
      ? pendingStep : null
  );

  lastIncremental = { runId, group: String(group), stepCount: steps.length, collapsedKey };

  if (pendingStep) {
    setTimeout(() => stepListEl?.querySelector(".pending-step-section")?.scrollIntoView({ block: "nearest" }), 0);
  }
}

/** Pilih step berdasarkan seq (di grup terpilih); state ke store, lompat editor lewat callback */
function selectStep(seq) {
  const store = getStore();
  const step = store.get().currentRun?.steps?.find((candidate) => candidate.seq === seq);
  if (!step) return;
  store.set({ selectedStep: step });
  onSelectStep?.(step);
}

/**
 * Pilih step dari luar daftar (otomatis setelah run, klik banner/status): pindah ke grupnya,
 * buka transaksinya, tampilkan snapshot-nya. Tidak membuka file di editor.
 * @param {Object} step
 */
export function focusStep(step) {
  const store = getStore();
  const state = store.get();
  const group = stepGroupOf(step, state.project?.runLogic);
  collapsedTransactions.delete(step.transaction || "No Transaction");
  lastRenderKey = "";
  store.set({ selectedIteration: group, selectedStep: step });
}

/** seq step terpilih pada render terakhir; berubah -> buka transaksinya & scroll ke barisnya */
let lastSelectedSeq = null;

/** Render banner status run (passed / failed / stopped / running) */
function updateBanner(state) {
  if (!resultBanner) return;
  const run = state.currentRun;
  const isRunning = state.isRunning;

  if (!run) {
    resultBanner.hidden = true;
    return;
  }

  const status = run.status;
  if (isRunning || status === "running") {
    resultBanner.hidden = true;
    return;
  }

  const steps = run.steps ?? [];
  const okCount = steps.filter(isOk).length;
  const failure = status === "failed" ? runFailure(run) : null;
  const durationSec = run.durationMs ? (run.durationMs / 1000).toFixed(1) + "s" : "";

  const isPassed = status === "passed";
  const isStopped = status === "stopped";

  const icon = isPassed ? "✓" : isStopped ? "■" : "✗";
  const label = isPassed ? "PASSED" : isStopped ? "STOPPED" : "FAILED";
  const colorClass = isPassed
    ? "bg-ok/15 border-ok/50 text-ok"
    : isStopped
      ? "bg-warn/15 border-warn/50 text-warn"
      : "bg-danger/15 border-danger/60 text-danger";
  const iconColor = isPassed ? "text-ok" : isStopped ? "text-warn" : "text-danger";

  const focusable = Boolean(focusStepAfterRun(run)) && !isPassed;
  resultBanner.hidden = false;
  resultBanner.className = `shrink-0 border-b px-3 py-1.5 ${colorClass} ${focusable ? "cursor-pointer hover:brightness-125" : ""}`;
  resultBanner.title = focusable ? "Show the step that failed" : "";
  resultBanner.innerHTML = `
    <div class="flex items-center gap-2">
      <span class="text-[13px] font-bold ${iconColor}">${icon}</span>
      <span class="font-mono text-[12px] font-bold tracking-wide">${label}</span>
      <span class="ml-auto shrink-0 font-mono text-[11px] opacity-70">${durationSec}</span>
    </div>
    <div class="font-mono text-[11px] opacity-80">${steps.length ? passFailLabel(okCount, steps.length) : "no requests"}${(run.options?.iterations ?? 1) > 1 ? ` <span class="opacity-70">(all ${run.options.iterations} iterations)</span>` : ""}</div>
    ${failure ? `<div class="mt-0.5 break-words font-mono text-[11px] [overflow-wrap:anywhere]">${escapeHtml(failure.text)}</div>` : ""}
  `;
}

/** Render hanya bila data yang relevan berubah (store juga berubah tiap event log) */
function render() {
  const state = getStore().get();
  const run = state.currentRun;

  const selectionChanged = (state.selectedStep?.seq ?? null) !== lastSelectedSeq;
  lastSelectedSeq = state.selectedStep?.seq ?? null;
  // Step dipilih dari editor: pastikan transaksinya terbuka agar barisnya terlihat
  if (selectionChanged && state.selectedStep) collapsedTransactions.delete(state.selectedStep.transaction || "No Transaction");

  const key = [
    run?.runId ?? "",
    run?.status ?? "",
    run?.steps?.length ?? 0,
    run?.transactions?.length ?? 0,
    run?.options?.iterations ?? 0,
    state.isRunning ? "1" : "0",
    state.selectedIteration,
    state.selectedStep?.seq ?? "",
    state.pendingStep?.seq ?? "",
    [...collapsedTransactions].join("|"),
  ].join("#");
  if (key === lastRenderKey) return;
  lastRenderKey = key;

  updateGroupSelector(state);
  updateBanner(state);
  renderSteps(state);

  if (selectionChanged && state.selectedStep) {
    stepListEl?.querySelector(`.step-item[data-seq="${state.selectedStep.seq}"]`)?.scrollIntoView({ block: "nearest" });
  }
}

/**
 * @param {HTMLElement} container
 * @param {{ onSelect?: (step: Object) => void }} [options] callback saat user mengklik step
 */
export function createStepList(container, { onSelect } = {}) {
  root = container;
  onSelectStep = onSelect ?? null;
  lastRenderKey = "";
  root.innerHTML = `
    <div class="flex h-full flex-col bg-sunken">
      <div id="runResultBanner" hidden class="shrink-0"></div>
      <div class="flex shrink-0 items-center gap-2 px-3 py-2">
        <label class="shrink-0 text-[11px] font-semibold text-muted" for="iterationSelect">View</label>
        <select id="iterationSelect" class="h-7 min-w-0 flex-1 rounded-[3px] border border-line bg-raised px-2 text-[12px] text-fg outline-none focus:border-accent">
          <option value="1">Iteration 1</option>
        </select>
        <button id="expandAllBtn" title="Expand all transactions" class="h-7 w-7 shrink-0 rounded-[3px] border border-line bg-raised text-[14px] text-muted hover:border-accent hover:text-fg">▾</button>
        <button id="collapseAllBtn" title="Collapse all transactions" class="h-7 w-7 shrink-0 rounded-[3px] border border-line bg-raised text-[14px] text-muted hover:border-accent hover:text-fg">▸</button>
      </div>
      <div id="stepListItems" class="min-h-0 flex-1 overflow-y-auto font-mono text-[12px]"></div>
    </div>
  `;

  resultBanner = root.querySelector("#runResultBanner");
  groupSelect = root.querySelector("#iterationSelect");
  stepListEl = root.querySelector("#stepListItems");
  collapseAllBtn = root.querySelector("#collapseAllBtn");
  expandAllBtn = root.querySelector("#expandAllBtn");

  // Event delegation: single listener for tx-header toggle + step-item select
  stepListEl.addEventListener("click", (e) => {
    const stepItem = e.target.closest(".step-item");
    if (stepItem) {
      e.stopPropagation();
      selectStep(Number(stepItem.dataset.seq));
      return;
    }
    const txHeader = e.target.closest(".tx-header");
    if (txHeader && txHeader.dataset.tx) {
      const txName = txHeader.dataset.tx;
      if (collapsedTransactions.has(txName)) collapsedTransactions.delete(txName);
      else collapsedTransactions.add(txName);
      lastRenderKey = "";
      render();
    }
  });

  resultBanner.addEventListener("click", () => {
    const step = focusStepAfterRun(getStore().get().currentRun);
    if (step) focusStep(step);
  });

  collapseAllBtn.addEventListener("click", () => {
    const state = getStore().get();
    const run = state.currentRun;
    const runLogic = state.project?.runLogic;
    const group = state.selectedIteration;
    const steps = (run?.steps ?? []).filter((step) => stepGroupOf(step, runLogic) === group);
    for (const step of steps) collapsedTransactions.add(step.transaction || "No Transaction");
    lastRenderKey = "";
    render();
  });

  expandAllBtn.addEventListener("click", () => {
    collapsedTransactions.clear();
    lastRenderKey = "";
    render();
  });

  groupSelect.addEventListener("change", () => {
    const value = groupSelect.value;
    collapsedTransactions.clear();
    seenTransactions.clear();
    getStore().set({ selectedIteration: value === "init" || value === "end" ? value : Number(value), selectedStep: null });
  });

  unsubscribe = subscribe(render);

  return {
    destroy() {
      unsubscribe?.();
      unsubscribe = null;
      lastIncremental = { runId: "", group: "", stepCount: 0, collapsedKey: "" };
      root = null;
      groupSelect = null;
      stepListEl = null;
      resultBanner = null;
      collapseAllBtn = null;
      expandAllBtn = null;
      onSelectStep = null;
    },
    selectStep,
  };
}
