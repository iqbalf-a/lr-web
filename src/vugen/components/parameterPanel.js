/**
 * src/components/parameterPanel.js — Panel Parameter: tabel Name / Value, bisa diurutkan menurut nama.
 *
 * Dua versi:
 * - "Parameter VuGen": parameter `{nama}` — dari file `.dat`, `lr_save_string`, `web_reg_save_param*`
 *   (boundary / regexp / JSONPath), `lr_param_sprintf`, `web_convert_from_formatted`, `LR.setParam`.
 *   Nilainya adalah nilai PADA step terpilih (parameter yang diisi berulang, mis. transName, berubah per step).
 * - "Variabel C": variabel script C (`int i`, `double seq1`, `char* nama`, ...) yang terlihat di baris step terpilih.
 *
 * Asal-usul (sumber, tipe C, file:baris) ada di tooltip nama, bukan kolom tambahan.
 */

import { getState, subscribe } from "../store.js";
import { escapeHtml } from "../utils/html.js";
import { paramsAtEnd, paramsAtStep, sortByName } from "../utils/params.js";
import { copyText } from "../utils/clipboard.js";

/** @type {HTMLElement|null} */
let root = null;
/** @type {HTMLElement|null} */
let contentEl = null;
/** @type {Function|null} */
let unsubscribe = null;
/** @type {"vugen" | "c"} */
let mode = "vugen";
/** @type {"asc" | "desc"} */
let sortDirection = "asc";
let lastRenderKey = "";

/** Baris tabel mode VuGen: nilai pada step terpilih, atau keadaan terakhir run bila belum ada step terpilih */
function vugenRows(run, step) {
  const rows = step ? paramsAtStep(run.steps ?? [], step.seq) : paramsAtEnd(run);
  return rows.map((row) => ({
    name: row.name,
    value: row.value,
    hint: [row.source, row.file ? `${row.file}${row.line ? `:${row.line}` : ""}` : null].filter(Boolean).join(" · "),
  }));
}

/** Baris tabel mode C: variabel yang terlihat di baris step terpilih */
function cRows(step) {
  return (step?.vars ?? []).map((variable) => ({ name: variable.name, value: variable.value, hint: variable.type }));
}

const VALUE_MAX = 120;

function truncateValue(value) {
  if (value.length <= VALUE_MAX) return { display: value, truncated: false };
  return { display: value.slice(0, VALUE_MAX) + "…", truncated: true };
}

/** Tabel Name / Value; header Name dapat diklik untuk mengurutkan */
function tableHtml(rows) {
  const sorted = sortByName(rows, sortDirection);
  const arrow = sortDirection === "asc" ? "▲" : "▼";
  return `
    <table class="param-table w-full table-fixed border-collapse text-[11px]">
      <thead class="sticky top-0 bg-[#1b212b] text-left text-[#7d8896]">
        <tr>
          <th class="param-sort w-2/5 cursor-pointer select-none px-3 py-1.5 font-semibold hover:text-yellow-400" data-sort="name" title="Sort by name">Name ${arrow}</th>
          <th class="px-3 py-1.5 font-semibold">Value</th>
        </tr>
      </thead>
      <tbody>
        ${sorted
          .map((row) => {
            const { display, truncated } = truncateValue(row.value);
            return `
        <tr class="param-row group relative border-t border-[#232a33] align-top hover:bg-[#161c24]">
          <td class="param-name px-3 py-1 font-mono text-[#aab4c0] [overflow-wrap:anywhere]" title="${escapeHtml(row.hint)}">${escapeHtml(row.name)}</td>
          <td class="param-value relative px-3 py-1 font-mono text-green-300 [overflow-wrap:anywhere]">
            <span${truncated ? ` title="${escapeHtml(row.value)}"` : ""}>${escapeHtml(display)}</span>
            <button class="copy-btn absolute right-2 top-1 hidden rounded px-1.5 py-0.5 text-[10px] font-medium text-[#7d8896] hover:bg-[#2a3644] hover:text-[#e6edf3] group-hover:inline-block"
                    data-value="${escapeHtml(row.value)}" title="Copy value">Copy</button>
          </td>
        </tr>`;
          })
          .join("")}
      </tbody>
    </table>
  `;
}

function emptyHtml(message) {
  return `<div class="p-4 text-center text-[12px] text-[#5b6572]">${escapeHtml(message)}</div>`;
}

/** Preview rows from parameter definitions (before any run) */
function definitionRows(project) {
  if (!project?.parameters?.length) return [];
  return project.parameters.map(p => {
    let value = "";
    const type = p.type || "Table";
    if (type === "Time" || type === "Date") {
      value = computePreview(p.timeFormat || "%Y/%m/%d", p.timeOffsetSec ?? 0);
    } else if (type === "RndNum") {
      const lo = p.min ?? 0, hi = p.max ?? 100;
      value = `random(${lo}–${hi})`;
    } else if (type === "UniqueNumber") {
      value = `${p.startValue ?? 0}`;
    } else if (type === "Custom") {
      value = p.defaultValue ?? "";
    } else if (type === "GroupName") {
      value = "none";
    } else if (type === "Machine") {
      value = "(hostname)";
    } else if (type === "Userid") {
      value = "-1";
    } else if (type === "IterationNumber") {
      value = "1";
    } else if (Array.isArray(p.values) && p.values.length > 0) {
      value = p.values[0];
    }
    return { name: p.name, value, hint: type + (p.file ? ` · ${p.file}` : "") };
  });
}

const MONTHS_SHORT = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const MONTHS_LONG = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const DAYS_SHORT = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const DAYS_LONG = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];

function computePreview(format, offsetSec) {
  const d = new Date(Date.now() + offsetSec * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  const dayOfYear = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 86400000);
  return (format || "%Y/%m/%d")
    .replace(/%Y/g, String(d.getFullYear()))
    .replace(/%y/g, String(d.getFullYear()).slice(-2))
    .replace(/%m/g, pad(d.getMonth() + 1))
    .replace(/%B/g, MONTHS_LONG[d.getMonth()])
    .replace(/%b/g, MONTHS_SHORT[d.getMonth()])
    .replace(/%d/g, pad(d.getDate()))
    .replace(/%e/g, String(d.getDate()))
    .replace(/%j/g, String(dayOfYear).padStart(3, "0"))
    .replace(/%A/g, DAYS_LONG[d.getDay()])
    .replace(/%a/g, DAYS_SHORT[d.getDay()])
    .replace(/%H/g, pad(d.getHours()))
    .replace(/%I/g, pad(d.getHours() % 12 || 12))
    .replace(/%M/g, pad(d.getMinutes()))
    .replace(/%S/g, pad(d.getSeconds()))
    .replace(/%p/g, d.getHours() < 12 ? "AM" : "PM");
}

/** Render panel */
function render() {
  if (!contentEl) return;
  const state = getState();
  const run = state.currentRun;
  const step = state.selectedStep;
  const project = state.project;

  const paramCount = project?.parameters?.length ?? 0;
  const key = [mode, sortDirection, run?.runId ?? "", run?.steps?.length ?? 0, step?.seq ?? "", run?.params ? Object.keys(run.params).length : -1, paramCount].join("#");
  if (key === lastRenderKey) return;
  lastRenderKey = key;

  const vugen = run ? vugenRows(run, step) : [];
  const defRows = !run ? definitionRows(project) : [];
  const cVars = cRows(step);

  let rows, scope;
  if (mode === "vugen") {
    rows = vugen.length > 0 ? vugen : defRows;
    scope = step ? `at Snapshot #${step.seq} · ${step.file}:${step.line}` : run ? "last run state" : defRows.length > 0 ? "definitions (preview)" : "";
  } else {
    rows = cVars;
    scope = step ? `at Snapshot #${step.seq} · ${step.file}:${step.line}` : "";
  }

  const tab = (id, label, count) =>
    `<button type="button" role="tab" data-mode="${id}" aria-selected="${mode === id}" class="param-mode ui-tab">${escapeHtml(label)}<span class="ui-count">${escapeHtml(count)}</span></button>`;

  let body;
  if (mode === "c" && !step) body = emptyHtml("Select a step (or click an API area in the editor) to view C variables at that line");
  else if (rows.length === 0) body = emptyHtml(mode === "vugen" ? "No parameters defined" : "No C variables at this line");
  else body = tableHtml(rows);

  contentEl.innerHTML = `
    <div class="panel-toolbar !px-1" role="tablist">
      ${tab("vugen", "VuGen Parameters", vugen.length || defRows.length)}
      ${tab("c", "C Variables", step ? cVars.length : "–")}
      <span class="param-scope ml-auto min-w-0 truncate pr-2 text-[11px] text-[#7d8896]" title="${escapeHtml(scope)}">${escapeHtml(scope)}</span>
    </div>
    <div class="param-body flex-1 overflow-auto">${body}</div>
  `;

  contentEl.querySelectorAll(".param-mode").forEach((button) => {
    button.addEventListener("click", () => {
      mode = button.dataset.mode === "c" ? "c" : "vugen";
      lastRenderKey = "";
      render();
    });
  });
  contentEl.querySelector(".param-sort")?.addEventListener("click", () => {
    sortDirection = sortDirection === "asc" ? "desc" : "asc";
    lastRenderKey = "";
    render();
  });
  contentEl.querySelectorAll(".copy-btn").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const ok = await copyText(btn.dataset.value);
      const orig = btn.textContent;
      btn.textContent = ok ? "Copied!" : "Failed";
      if (ok) btn.classList.add("text-green-400");
      setTimeout(() => { btn.textContent = orig; btn.classList.remove("text-green-400"); }, 1200);
    });
  });
}

export function createParameterPanel(container) {
  root = container;
  lastRenderKey = "";
  root.innerHTML = `<div id="content" class="flex h-full flex-col bg-[#141922]"></div>`;
  contentEl = root.querySelector("#content");

  unsubscribe = subscribe(render);

  return {
    destroy() {
      unsubscribe?.();
      unsubscribe = null;
      root = null;
      contentEl = null;
    },
  };
}
