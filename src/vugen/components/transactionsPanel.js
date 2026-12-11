/**
 * src/components/transactionsPanel.js — Panel Transaksi: ringkasan per nama transaksi.
 *
 * Menampilkan tabel: Nama · Hasil (mis. "1 failed · 2 passed") · Avg, plus Min/Max bila panel cukup
 * lebar (container query). Nama tidak dipenggal di tengah kata: dipotong dengan elipsis + tooltip.
 * Klik baris → tampilkan step transaksi itu (yang gagal lebih dulu) di daftar step & Snapshot.
 */

import { getState, subscribe } from "../store.js";
import { escapeHtml } from "../../shared/html.js";
import { passFailLabel } from "../utils/steps.js";

/** @type {((name: string) => void) | null} */
let onSelectTx = null;

/** @type {HTMLElement|null} */
let root = null;
/** @type {HTMLElement|null} */
let contentEl = null;
/** @type {HTMLElement|null} */
let txnCountEl = null;
/** @type {Function|null} */
let unsubscribe = null;
let lastRenderKey = "";

/** Hitung ringkasan per nama dari array transaksi */
function summarize(transactions) {
  const map = new Map();
  for (const t of transactions) {
    let entry = map.get(t.name);
    if (!entry) {
      entry = { name: t.name, count: 0, pass: 0, fail: 0, minMs: Infinity, maxMs: -Infinity, totalMs: 0, rows: [] };
      map.set(t.name, entry);
    }
    entry.count++;
    if (t.status === "Pass") entry.pass++;
    else entry.fail++;
    entry.minMs = Math.min(entry.minMs, t.durationMs);
    entry.maxMs = Math.max(entry.maxMs, t.durationMs);
    entry.totalMs += t.durationMs;
    entry.rows.push(t);
  }
  return [...map.values()];
}

function fmtMs(ms) {
  return ms === Infinity || ms === -Infinity ? "–" : `${ms.toFixed(0)}`;
}

function emptyHtml(msg) {
  return `<div class="p-4 text-center text-[12px] text-dim">${escapeHtml(msg)}</div>`;
}

function render() {
  if (!contentEl) return;
  const state = getState();
  const run = state.currentRun;
  const transactions = run?.transactions ?? [];

  const key = [run?.runId ?? "", transactions.length].join("#");
  if (key === lastRenderKey) return;
  lastRenderKey = key;
  if (txnCountEl) txnCountEl.textContent = String(transactions.length);

  if (!run) {
    contentEl.innerHTML = emptyHtml("No run yet — start a run to see transaction results");
    return;
  }
  if (transactions.length === 0) {
    contentEl.innerHTML = emptyHtml("No transactions yet");
    return;
  }

  const summary = summarize(transactions);

  const rows = summary.map(s => {
    const avgMs = s.count > 0 ? s.totalMs / s.count : 0;
    const statusClass = s.fail > 0 ? "text-danger" : "text-ok";
    const title = `${s.name} · ${passFailLabel(s.pass, s.count)} · min ${fmtMs(s.minMs)} / avg ${fmtMs(avgMs)} / max ${fmtMs(s.maxMs)} ms`;
    return `
      <tr class="cursor-pointer border-t border-line hover:bg-raised" data-tx="${escapeHtml(s.name)}" title="${escapeHtml(title)}">
        <td class="truncate px-3 py-1 font-mono ${s.fail > 0 ? "text-danger" : "text-fg-subtle"}">${escapeHtml(s.name)}</td>
        <td class="truncate px-2 py-1 ${statusClass}">${passFailLabel(s.pass, s.count)}</td>
        <td class="hidden px-2 py-1 text-right tabular-nums text-fg-subtle @[26rem]:table-cell">${fmtMs(s.minMs)}</td>
        <td class="px-3 py-1 text-right tabular-nums text-fg-subtle">${fmtMs(avgMs)}</td>
        <td class="hidden px-3 py-1 text-right tabular-nums text-fg-subtle @[26rem]:table-cell">${fmtMs(s.maxMs)}</td>
      </tr>`;
  }).join("");

  contentEl.innerHTML = `
    <div class="@container flex-1 overflow-auto">
      <table class="w-full table-fixed border-collapse text-[11px]">
        <thead class="sticky top-0 bg-raised text-left text-muted">
          <tr>
            <th class="px-3 py-1.5 font-semibold">Name</th>
            <th class="w-[7.5rem] px-2 py-1.5 font-semibold">Result</th>
            <th class="hidden w-16 px-2 py-1.5 text-right font-semibold @[26rem]:table-cell">Min ms</th>
            <th class="w-16 px-3 py-1.5 text-right font-semibold">Avg ms</th>
            <th class="hidden w-16 px-3 py-1.5 text-right font-semibold @[26rem]:table-cell">Max ms</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

/**
 * @param {HTMLElement} container
 * @param {{ onSelect?: (name: string) => void }} [options] klik baris transaksi
 */
export function createTransactionsPanel(container, { onSelect } = {}) {
  root = container;
  onSelectTx = onSelect ?? null;
  lastRenderKey = "";
  root.innerHTML = `<div class="flex h-full flex-col bg-surface">
    <div class="panel-toolbar">
      <span class="text-[12px] font-medium text-fg">Transactions</span>
      <span id="txnCount" class="ui-count">0</span>
    </div>
    <div id="txn-content" class="flex min-h-0 flex-1 flex-col"></div>
  </div>`;
  contentEl = root.querySelector("#txn-content");
  txnCountEl = root.querySelector("#txnCount");
  contentEl?.addEventListener("click", (event) => {
    const row = /** @type {HTMLElement} */ (event.target).closest("tr[data-tx]");
    if (row instanceof HTMLElement && row.dataset.tx) onSelectTx?.(row.dataset.tx);
  });

  unsubscribe = subscribe(render);

  return {
    destroy() {
      unsubscribe?.();
      unsubscribe = null;
      root = null;
      contentEl = null;
      onSelectTx = null;
    },
  };
}
