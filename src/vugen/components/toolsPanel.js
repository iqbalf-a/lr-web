/**
 * src/components/toolsPanel.js — Tab Tools: perf-toolbox copy-paste tools.
 *
 * Tool script (bukan HAR) bisa langsung memakai file yang terbuka di editor ("Use current file")
 * dan menulis hasilnya kembali ke sana ("Apply to <file>", bisa di-undo dengan Ctrl+Z), jadi
 * tidak perlu copy-paste manual. Tombol proses sengaja tidak memakai ikon/label "Run" agar tidak
 * tertukar dengan Run script.
 */

import { callTool } from "../api.js";
import { escapeHtml } from "../../shared/html.js";

const TOOLS = [
  {
    id: "rawIndexer",
    label: "Raw Indexer",
    desc: "Normalize transactions + rename RPS_* (3 rules)",
    hasDropZone: false,
    options: [
      { key: "startStep", label: "Start step", type: "number", default: 1 },
      { key: "bpOverride", label: "BP override", type: "text", default: "", placeholder: "auto" },
    ],
    runLabel: "Process",
  },
  {
    id: "txIndexer",
    label: "Tx Indexer",
    desc: "Only renumbers transactions; web requests are unchanged",
    hasDropZone: false,
    options: [
      { key: "startStep", label: "Start step", type: "number", default: 1 },
      { key: "bpNum", label: "BP number", type: "text", default: "", placeholder: "auto" },
    ],
    runLabel: "Process",
  },
  {
    id: "snapshotIndexer",
    label: "Snapshot Indexer",
    desc: "Renumber Snapshot=tN starting from 1",
    hasDropZone: false,
    options: [
      { key: "startIndex", label: "Start index", type: "number", default: 1 },
    ],
    runLabel: "Process",
  },
  {
    id: "seqWrapper",
    label: "Seq Wrapper",
    desc: "Add/replace startTime + seqN on every web request",
    hasDropZone: false,
    options: [
      { key: "seqVar", label: "Seq var", type: "text", default: "seq1", placeholder: "seq1" },
    ],
    runLabel: "Process",
  },
  {
    id: "actionIndexer",
    label: "Action Indexer",
    desc: "Wrap RPS_BP000_01_02_x → lr_eval_string(\"RPS_{subTrans}_02_x\")",
    hasDropZone: false,
    options: [
      { key: "paramName", label: "Param name", type: "text", default: "subTrans", placeholder: "subTrans" },
    ],
    runLabel: "Process",
  },
  {
    id: "harConverter",
    label: "HAR Converter",
    desc: "Browser HAR → VuGen script C",
    hasDropZone: true,
    options: [
      { key: "bpName", label: "BP Name", type: "text", default: "BP000" },
      { key: "startStep", label: "Step", type: "number", default: 1 },
      { key: "addSeqTiming", label: "Add seq timing", type: "checkbox", default: true },
      {
        key: "includeTypes", label: "Resource types", type: "checkboxgroup",
        items: [
          { value: "fetch",      label: "fetch/xhr", default: true,  types: ["fetch", "xhr"] },
          { value: "stylesheet", label: "css",       default: true,  types: ["stylesheet"] },
          { value: "document",   label: "doc",       default: true,  types: ["document"] },
          { value: "script",     label: "js",        default: true,  types: ["script"] },
          { value: "font",       label: "font",      default: true,  types: ["font"] },
          { value: "image",      label: "img",       default: true,  types: ["image"] },
          { value: "media",      label: "media",     default: false, types: ["media"] },
          { value: "manifest",   label: "manifest",  default: false, types: ["manifest"] },
          { value: "websocket",  label: "socket",    default: false, types: ["websocket"] },
          { value: "wasm",       label: "wasm",      default: false, types: ["wasm"] },
          { value: "other",      label: "other",     default: true,  types: ["other"] },
        ],
      },
    ],
    runLabel: "Convert",
  },
];

const METHOD_COLOR = { GET: "text-info", POST: "text-accent", PUT: "text-ok", DELETE: "text-danger", PATCH: "text-violet" };
const SKIP_REQ_PREVIEW = new Set(["cookie", "user-agent", "accept-encoding", "connection", "accept-language", "accept"]);
const SKIP_RES_PREVIEW = new Set(["set-cookie"]);

/**
 * @param {HTMLElement} container
 * @param {{
 *   getActiveDoc?: () => ({ path: string, text: string } | null),
 *   applyToActiveDoc?: (text: string) => string | null,
 * }} [hooks] applyToActiveDoc: kembalikan pesan error, atau null bila berhasil
 */
export function createToolsPanel(container, { getActiveDoc, applyToActiveDoc } = {}) {
  let activeTool = TOOLS[0];
  let harFile = null;
  let harInputMode = "file";
  // HAR preview state
  let harPreview = null;      // [{ idx, name, method, url, status, timing, type }] | null
  let harRawEntries = null;   // raw har.log.entries for body lookup
  let selectedPreviewIdx = -1;
  let harActiveTab = "convert"; // "convert" | "snapshot"
  let harDetailTab = "response"; // "request" | "response"

  function clearPreview() {
    harPreview = null;
    harRawEntries = null;
    selectedPreviewIdx = -1;
    harActiveTab = "convert";
    harDetailTab = "response";
  }

  function renderOptions(tool) {
    return tool.options.map(opt => {
      const id = `tools-opt-${opt.key}`;
      if (opt.type === "checkbox") {
        return `<label class="flex cursor-pointer items-center gap-2 text-[12px] text-fg-soft">
          <input type="checkbox" id="${id}" data-key="${opt.key}" ${opt.default ? "checked" : ""} class="ui-toggle" />
          ${escapeHtml(opt.label)}
        </label>`;
      }
      if (opt.type === "checkboxgroup") {
        return `<div class="w-full">
          <div class="mb-1 text-[11px] text-muted">${escapeHtml(opt.label)}</div>
          <div class="flex flex-wrap gap-x-3 gap-y-1">
            ${opt.items.map(item => `
              <label class="flex cursor-pointer items-center gap-1 text-[11px] text-fg-soft">
                <input type="checkbox" data-key="${opt.key}" data-value="${item.value}" ${item.default ? "checked" : ""} class="ui-toggle" />
                ${escapeHtml(item.label)}
              </label>`).join("")}
          </div>
        </div>`;
      }
      return `<label class="flex items-center gap-2 text-[12px] text-muted">
        <span class="shrink-0">${escapeHtml(opt.label)}</span>
        <input type="${opt.type}" id="${id}" data-key="${opt.key}" value="${escapeHtml(opt.default)}"
          ${opt.placeholder ? `placeholder="${escapeHtml(opt.placeholder)}"` : ""}
          class="ui-field ${opt.type === "number" ? "w-16" : "w-28"}" />
      </label>`;
    }).join("");
  }

  function renderSidebar() {
    return TOOLS.map(t => `
      <button type="button" data-tool="${t.id}"
        class="w-full cursor-pointer px-3 py-2 text-left text-[12px] leading-tight transition-colors
          ${t.id === activeTool.id
            ? "bg-accent/10 text-accent font-semibold"
            : "text-fg-soft hover:bg-hover hover:text-fg"}">
        ${escapeHtml(t.label)}
      </button>`).join("");
  }

  function renderHarInput() {
    const switcher = `
      <div class="mb-2 flex w-fit overflow-hidden rounded-[3px] border border-line">
        <button type="button" data-har-mode="file"
          class="cursor-pointer px-3 py-1 text-[11px] transition-colors ${harInputMode === "file" ? "bg-accent/10 text-accent font-semibold" : "text-muted hover:text-fg-soft"}">
          File
        </button>
        <button type="button" data-har-mode="paste"
          class="cursor-pointer border-l border-line px-3 py-1 text-[11px] transition-colors ${harInputMode === "paste" ? "bg-accent/10 text-accent font-semibold" : "text-muted hover:text-fg-soft"}">
          Paste
        </button>
      </div>`;

    if (harInputMode === "paste") {
      return switcher + `<textarea id="tools-input" rows="8" spellcheck="false" placeholder="Paste the .har file content (JSON) here..."
        class="w-full flex-1 resize-none rounded-[3px] border border-line bg-raised px-2.5 py-2 font-mono text-[12px] text-fg outline-none placeholder:text-dim focus:border-accent"></textarea>`;
    }

    if (harFile) {
      return switcher + `<div class="flex items-center gap-2 rounded-[3px] border border-line-strong bg-raised px-3 py-2 text-[12px]">
        <span class="flex-1 font-mono text-fg-soft truncate">${escapeHtml(harFile.name)}</span>
        <button type="button" id="tools-clear-har" aria-label="Remove file" class="cursor-pointer text-muted hover:text-danger leading-none shrink-0">
          <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true"><path d="M1 1L9 9M9 1L1 9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
        </button>
      </div>`;
    }
    return switcher + `<div id="tools-drop-zone" role="button" aria-label="Drop a .har or .json file, or click to browse"
      class="flex flex-col items-center justify-center gap-1 rounded-[3px] border-2 border-dashed border-line-strong bg-raised py-6 cursor-pointer text-[12px] text-dim hover:border-line-hover hover:text-muted transition-colors focus:outline-none focus:border-accent"
      tabindex="0">
      <span>Drop .har / .json file here</span>
      <span class="text-[11px]">or click to browse</span>
      <input type="file" id="tools-har-input" accept=".har,.json" class="hidden" />
    </div>`;
  }

  function renderHarPreviewList() {
    return `<div id="har-list" class="w-[42%] shrink-0 overflow-auto border-r border-line">
      ${harPreview.map((entry, i) => {
        const isSelected = i === selectedPreviewIdx;
        let urlPath;
        try { urlPath = new URL(entry.url).pathname; } catch { urlPath = entry.url; }
        const statusCls = entry.status >= 500 ? "text-danger" : entry.status >= 400 ? "text-accent" : entry.status >= 300 ? "text-warn" : "text-ok";
        const methodCls = METHOD_COLOR[entry.method] ?? "text-fg-soft";
        return `<div class="har-row flex items-center gap-1 cursor-pointer px-2 py-[3px] text-[11px] ${isSelected ? "bg-accent/10" : "hover:bg-raised"}" data-preview-idx="${i}" title="${escapeHtml(entry.url)}">
          <span class="w-9 shrink-0 font-mono font-bold ${methodCls}">${escapeHtml(entry.method)}</span>
          <span class="w-8 shrink-0 font-mono ${statusCls}">${entry.status}</span>
          <span class="flex-1 overflow-hidden font-mono text-fg-soft" style="direction:rtl;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(urlPath)}</span>
          <span class="shrink-0 text-[10px] text-dim">${entry.timing}ms</span>
        </div>`;
      }).join("")}
    </div>`;
  }

  function renderHarPreviewDetailInner() {
    if (selectedPreviewIdx < 0 || !harPreview || !harRawEntries) {
      return `<div class="flex h-full items-center justify-center text-[12px] text-dim">Select a request to view details</div>`;
    }
    const preview = harPreview[selectedPreviewIdx];
    if (!preview || preview.idx < 0) return "";
    const raw = harRawEntries[preview.idx];
    if (!raw) return "";
    const { request, response } = raw;

    const reqHeaders = (request.headers || []).filter(h => !SKIP_REQ_PREVIEW.has(h.name.toLowerCase()));
    const resHeaders = (response.headers || []).filter(h => !SKIP_RES_PREVIEW.has(h.name.toLowerCase()));

    let resBody = response.content?.text ?? null;
    if (response.content?.encoding === "base64" && resBody) {
      const ct = (response.content.mimeType || "").toLowerCase();
      if (!ct.startsWith("text/") && !ct.includes("json") && !ct.includes("xml")) {
        resBody = `[binary content — ${resBody.length} base64 chars]`;
      } else {
        try { resBody = atob(resBody); } catch { /* keep as-is */ }
      }
    }
    const reqBody = request.postData?.text ?? null;

    const statusCls = preview.status >= 500 ? "text-danger" : preview.status >= 400 ? "text-accent" : preview.status >= 300 ? "text-warn" : "text-ok";
    const methodCls = METHOD_COLOR[preview.method] ?? "text-fg-soft";

    const VALUE_LIMIT = 120;
    function headerTable(headers) {
      if (!headers.length) return `<div class="p-2 text-[11px] italic text-dim">No headers</div>`;
      return `<table class="w-full font-mono text-[11px]"><tbody>${headers.map(h => {
        const v = h.value;
        const truncated = v.length > VALUE_LIMIT;
        const display = truncated ? escapeHtml(v.slice(0, VALUE_LIMIT)) + `<span class="har-more hidden text-fg-soft">${escapeHtml(v.slice(VALUE_LIMIT))}</span><button type="button" class="har-show-more ml-1 text-accent hover:underline">…more</button>` : escapeHtml(v);
        return `<tr class="border-b border-page">
          <td class="py-[2px] pr-2 align-top whitespace-nowrap text-accent">${escapeHtml(h.name)}</td>
          <td class="break-all py-[2px] text-fg-soft">${display}</td>
        </tr>`;
      }).join("")}</tbody></table>`;
    }

    function prettyJson(text) {
      try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return text; }
    }

    const BODY_LIMIT = 15000;
    function bodyBlock(text, mimeType = "") {
      if (!text) return `<div class="p-2 text-[11px] italic text-dim">No body</div>`;
      const isJson = mimeType.includes("json") || (text.trimStart().startsWith("{") || text.trimStart().startsWith("["));
      const display = isJson ? prettyJson(text) : text;
      const truncated = display.length > BODY_LIMIT;
      const shown = truncated ? display.slice(0, BODY_LIMIT) : display;
      const color = isJson ? "text-ok" : "text-fg-soft";
      return `<pre class="p-2 font-mono text-[11px] leading-[1.55] ${color} whitespace-pre-wrap [overflow-wrap:anywhere]">${escapeHtml(shown)}${
        truncated ? `<span class="har-more hidden">${escapeHtml(display.slice(BODY_LIMIT))}</span><button type="button" class="har-show-more block mt-1 text-accent hover:underline">… show all (${(display.length/1024).toFixed(0)} KB)</button>` : ""
      }</pre>`;
    }

    function section(title, innerHtml) {
      return `<div class="mb-3">
        <div class="mb-1 text-[10px] font-semibold uppercase tracking-wide text-fg-subtle">${title}</div>
        <div class="overflow-hidden rounded-[3px] bg-raised">${innerHtml}</div>
      </div>`;
    }

    const resMimeType = response.content?.mimeType ?? "";

    const tabBar = `<div class="mb-3 flex shrink-0 border-b border-line">
      ${["request","response","raw"].map(t => `
        <button type="button" data-detail-tab="${t}"
          class="cursor-pointer px-3 py-1.5 text-[11px] transition-colors capitalize ${harDetailTab === t ? "border-b-2 border-accent -mb-px text-accent font-medium" : "text-muted hover:text-fg-soft"}">
          ${t.charAt(0).toUpperCase() + t.slice(1)}
        </button>`).join("")}
    </div>`;

    let content;
    if (harDetailTab === "request") {
      const urlLine = `<div class="flex items-center gap-2 p-2">
        <span class="font-bold font-mono ${methodCls}">${escapeHtml(preview.method)}</span>
        <span class="font-mono text-[11px] text-info break-all">${escapeHtml(preview.url)}</span>
      </div>`;
      const reqMime = (request.headers || []).find(h => h.name.toLowerCase() === "content-type")?.value ?? "";
      content = section("Request", urlLine)
        + section("Headers", headerTable(reqHeaders))
        + (reqBody ? section("Body", bodyBlock(reqBody, reqMime)) : "");
    } else if (harDetailTab === "response") {
      const statusLine = `<div class="flex items-center gap-2 p-2">
        <span class="font-mono font-bold ${statusCls}">${preview.status}</span>
        <span class="text-[11px] text-muted">${preview.timing}ms · ${escapeHtml(preview.type)}</span>
      </div>`;
      content = section("Response", statusLine)
        + section("Headers", headerTable(resHeaders))
        + section("Body", bodyBlock(resBody, resMimeType));
    } else {
      // Raw tab
      let host = "", reqPath = preview.url;
      try { const u = new URL(preview.url); host = u.host; reqPath = u.pathname + u.search; } catch { /* keep */ }
      const allReqH = (request.headers || []).map(h => `${h.name}: ${h.value}`).join("\n");
      const allResH = (response.headers || []).map(h => `${h.name}: ${h.value}`).join("\n");
      const rawReq = `${preview.method} ${reqPath} HTTP/1.1\nHost: ${host}\n${allReqH}${reqBody ? "\n\n" + reqBody : ""}`;
      const rawRes = `HTTP/1.1 ${preview.status}\n${allResH}${resBody ? "\n\n" + resBody : ""}`;
      const rawPre = (text, color) => `<pre class="p-2 font-mono text-[11px] leading-[1.55] ${color} whitespace-pre-wrap [overflow-wrap:anywhere]">${escapeHtml(text)}</pre>`;
      content = section("Raw Request", rawPre(rawReq, "text-ok"))
        + section("Raw Response", rawPre(rawRes, "text-warn"));
    }

    return tabBar + content;
  }

  function renderToolFormContent(tool, outputRows) {
    return `
      <div class="mb-2">
        <div class="text-[13px] font-semibold text-fg">${escapeHtml(tool.label)}</div>
        <div class="text-[11px] text-muted">${escapeHtml(tool.desc)}</div>
      </div>
      <div class="mb-2 flex flex-wrap items-center gap-3">
        ${renderOptions(tool)}
      </div>
      <!-- uppercase tracking-wide: matches existing panel section header convention in this app -->
      <div class="mb-1 flex items-center gap-2">
        <label ${!tool.hasDropZone || harInputMode === "paste" ? 'for="tools-input"' : ''} class="text-[11px] font-semibold text-muted uppercase tracking-wide">Input</label>
        ${!tool.hasDropZone && getActiveDoc ? `<button type="button" id="tools-use-current"
          class="ml-auto h-5 cursor-pointer shrink-0 rounded-[3px] border border-line-strong px-2 text-[10px] leading-none text-fg-subtle hover:border-accent hover:text-accent">
          Use current file
        </button>` : ""}
      </div>
      ${tool.hasDropZone
        ? renderHarInput()
        : `<textarea id="tools-input" rows="10" spellcheck="false" placeholder="Paste a VuGen script here, or click Use current file..."
            class="w-full flex-1 resize-none rounded-[3px] border border-line bg-raised px-2.5 py-2 font-mono text-[12px] text-fg outline-none placeholder:text-dim focus:border-accent"></textarea>`
      }
      <div class="mt-2">
        <button type="button" id="tools-run-btn"
          class="flex h-8 cursor-pointer items-center gap-1.5 rounded-[3px] border border-accent bg-accent px-4 text-[12px] font-bold text-on-accent hover:bg-accent-hover disabled:opacity-40 disabled:cursor-not-allowed">
          ${escapeHtml(tool.runLabel)}
        </button>
      </div>
      <div class="mt-3 flex flex-wrap items-center gap-2">
        <label for="tools-output" class="text-[11px] font-semibold text-muted uppercase tracking-wide">Output</label>
        <span class="ml-auto"></span>
        <button type="button" id="tools-apply-btn" hidden
          class="h-5 cursor-pointer shrink-0 rounded-[3px] border border-accent/60 px-2 text-[10px] leading-none text-accent hover:border-accent">
          Apply to editor
        </button>
        <button type="button" id="tools-copy-btn" hidden
          class="h-5 cursor-pointer shrink-0 rounded-[3px] border border-line-strong px-2 text-[10px] leading-none text-fg-subtle hover:border-accent hover:text-accent">
          Copy
        </button>
      </div>
      <div id="tools-log" hidden class="mb-1 whitespace-pre-wrap rounded-[3px] bg-raised px-2.5 py-1.5 text-[11px] font-mono text-muted [overflow-wrap:anywhere]"></div>
      <textarea id="tools-output" rows="${outputRows}" readonly spellcheck="false" placeholder="The result appears here..."
        class="w-full flex-1 resize-none rounded-[3px] border border-line bg-page px-2.5 py-2 font-mono text-[12px] text-fg outline-none placeholder:text-dim focus:border-accent"></textarea>`;
  }

  function renderHarConverter(tool) {
    const count = harPreview?.length ?? 0;
    const snapshotLabel = count ? `Snapshot (${count})` : "Snapshot";
    const tabBar = `
      <div class="shrink-0 flex border-b border-line">
        <button type="button" data-har-tab="convert"
          class="cursor-pointer px-4 py-2 text-[12px] transition-colors ${harActiveTab === "convert" ? "border-b-2 border-accent -mb-px text-accent font-medium" : "text-muted hover:text-fg-soft"}">
          Convert
        </button>
        <button type="button" data-har-tab="snapshot" ${!count ? "disabled" : ""}
          class="cursor-pointer px-4 py-2 text-[12px] transition-colors ${harActiveTab === "snapshot" ? "border-b-2 border-accent -mb-px text-accent font-medium" : "text-muted hover:text-fg-soft"} ${!count ? "opacity-40 cursor-not-allowed" : ""}">
          ${snapshotLabel}
        </button>
      </div>`;

    const content = harActiveTab === "snapshot" && harPreview
      ? `<div class="flex min-h-0 flex-1">
          ${renderHarPreviewList()}
          <div id="har-detail" class="flex flex-col flex-1 min-h-0 px-3 py-2 overflow-auto text-[12px]">
            ${renderHarPreviewDetailInner()}
          </div>
        </div>`
      : `<div class="flex-1 overflow-auto px-3 py-3">
          ${renderToolFormContent(tool, 10)}
        </div>`;

    return `<div class="flex h-full min-h-0 flex-col">${tabBar}${content}</div>`;
  }

  function renderMain() {
    const tool = activeTool;
    if (tool.id === "harConverter") return renderHarConverter(tool);
    return `<div class="flex h-full flex-col gap-0 overflow-auto px-3 py-3">
      ${renderToolFormContent(tool, 10)}
    </div>`;
  }

  function render() {
    container.innerHTML = `
      <div class="flex h-full min-h-0">
        <nav class="w-[130px] shrink-0 border-r border-line overflow-auto py-1">
          ${renderSidebar()}
        </nav>
        <div class="min-w-0 flex-1 overflow-hidden" id="tools-main">
          ${renderMain()}
        </div>
      </div>`;
    bindEvents();
  }

  function getOptions() {
    const opts = {};
    for (const opt of activeTool.options) {
      if (opt.type === "checkboxgroup") {
        const types = [];
        container.querySelectorAll(`[data-key="${opt.key}"]`).forEach(el => {
          if (el.checked) {
            const item = opt.items.find(i => i.value === el.dataset.value);
            if (item) types.push(...item.types);
          }
        });
        opts[opt.key] = types;
        continue;
      }
      const el = container.querySelector(`[data-key="${opt.key}"]`);
      if (!el) continue;
      if (opt.type === "checkbox") opts[opt.key] = el.checked;
      else if (opt.type === "number") opts[opt.key] = Number(el.value) || opt.default;
      else opts[opt.key] = el.value.trim() || undefined;
    }
    return opts;
  }

  function bindEvents() {
    // Sidebar
    container.querySelectorAll("[data-tool]").forEach(btn => {
      btn.addEventListener("click", () => {
        activeTool = TOOLS.find(t => t.id === btn.dataset.tool) ?? activeTool;
        harFile = null;
        harInputMode = "file";
        clearPreview();
        render();
      });
    });

    // HAR tabs (Convert / Snapshot)
    container.querySelectorAll("[data-har-tab]").forEach(btn => {
      btn.addEventListener("click", () => {
        if (btn.disabled) return;
        harActiveTab = btn.dataset.harTab;
        reRenderMain();
      });
    });

    // HAR input mode switcher
    container.querySelectorAll("[data-har-mode]").forEach(btn => {
      btn.addEventListener("click", () => {
        harInputMode = btn.dataset.harMode;
        clearPreview();
        reRenderMain();
      });
    });

    // Drop zone
    const dropZone = container.querySelector("#tools-drop-zone");
    const harInput = container.querySelector("#tools-har-input");
    const clearHar = container.querySelector("#tools-clear-har");

    if (dropZone) {
      dropZone.addEventListener("click", () => harInput?.click());
      dropZone.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") harInput?.click(); });
      dropZone.addEventListener("dragover", e => { e.preventDefault(); dropZone.classList.add("border-accent"); });
      dropZone.addEventListener("dragleave", () => dropZone.classList.remove("border-accent"));
      dropZone.addEventListener("drop", e => {
        e.preventDefault();
        dropZone.classList.remove("border-accent");
        const file = e.dataTransfer?.files?.[0];
        if (file) loadHarFile(file);
      });
    }
    if (harInput) {
      harInput.addEventListener("change", () => {
        const file = harInput.files?.[0];
        if (file) loadHarFile(file);
      });
    }
    if (clearHar) {
      clearHar.addEventListener("click", () => { harFile = null; clearPreview(); reRenderMain(); });
    }

    // Run
    const runBtn = container.querySelector("#tools-run-btn");
    if (runBtn) runBtn.addEventListener("click", runTool);

    // Isi input dari file yang terbuka di editor
    container.querySelector("#tools-use-current")?.addEventListener("click", () => {
      const doc = getActiveDoc?.();
      const inputEl = /** @type {HTMLTextAreaElement|null} */ (container.querySelector("#tools-input"));
      if (!doc) { showLog(["ERROR: No file is open in the editor."]); return; }
      if (inputEl) inputEl.value = doc.text;
      showLog([`Input taken from ${doc.path}.`]);
    });

    // Tulis hasil ke file aktif (undo: Ctrl+Z di editor)
    container.querySelector("#tools-apply-btn")?.addEventListener("click", () => {
      const out = /** @type {HTMLTextAreaElement|null} */ (container.querySelector("#tools-output"));
      if (!out?.value || !applyToActiveDoc) return;
      const doc = getActiveDoc?.();
      const error = applyToActiveDoc(out.value);
      showLog([error ? `ERROR: ${error}` : `Applied to ${doc?.path ?? "the editor"}. Press Ctrl+Z in the editor to undo, Ctrl+S to save.`]);
    });

    // Copy
    const copyBtn = container.querySelector("#tools-copy-btn");
    if (copyBtn) {
      copyBtn.addEventListener("click", () => {
        const out = container.querySelector("#tools-output");
        if (!out?.value) return;
        const text = out.value;
        const done = () => { copyBtn.textContent = "Copied!"; setTimeout(() => { copyBtn.textContent = "Copy"; }, 1500); };
        const fail = () => { copyBtn.textContent = "Failed"; setTimeout(() => { copyBtn.textContent = "Copy"; }, 1500); };
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(text).then(done).catch(() => {
            out.select();
            document.execCommand("copy") ? done() : fail();
          });
        } else {
          out.select();
          document.execCommand("copy") ? done() : fail();
        }
      });
    }

    // HAR preview list row click
    container.querySelectorAll(".har-row").forEach(row => {
      row.addEventListener("click", () => {
        const idx = parseInt(row.dataset.previewIdx, 10);
        if (idx === selectedPreviewIdx) return;
        selectedPreviewIdx = idx;
        // Update row highlight without full re-render
        container.querySelectorAll(".har-row").forEach((r, i) => {
          r.classList.toggle("bg-accent/10", i === idx);
          r.classList.toggle("hover:bg-raised", i !== idx);
        });
        const detailEl = container.querySelector("#har-detail");
        if (detailEl) { detailEl.innerHTML = renderHarPreviewDetailInner(); bindDetailEvents(); }
      });
    });
    bindDetailEvents();
  }

  function bindDetailEvents() {
    container.querySelectorAll("[data-detail-tab]").forEach(btn => {
      btn.addEventListener("click", () => {
        harDetailTab = btn.dataset.detailTab;
        const detailEl = container.querySelector("#har-detail");
        if (detailEl) { detailEl.innerHTML = renderHarPreviewDetailInner(); bindDetailEvents(); }
      });
    });
    container.querySelectorAll(".har-show-more").forEach(btn => {
      btn.addEventListener("click", () => {
        const moreEl = btn.previousElementSibling;
        if (moreEl?.classList.contains("har-more")) { moreEl.classList.remove("hidden"); btn.remove(); }
      });
    });
  }

  /** Tombol "Apply to <file>": hanya untuk tool script, bila ada hasil dan file terbuka */
  function updateApplyButton(hasOutput) {
    const btn = container.querySelector("#tools-apply-btn");
    if (!btn) return;
    const doc = getActiveDoc?.();
    const output = /** @type {HTMLTextAreaElement|null} */ (container.querySelector("#tools-output"))?.value ?? "";
    // Hasil sama persis dengan isi file: tidak ada yang perlu diterapkan
    const usable = hasOutput && !activeTool.hasDropZone && Boolean(applyToActiveDoc) && Boolean(doc) && output !== doc?.text;
    btn.hidden = !usable;
    if (usable && doc) {
      btn.textContent = `Apply to ${doc.path.split(/[\\/]/).pop()}`;
      btn.title = `Replace the content of ${doc.path} with this result (undo with Ctrl+Z)`;
    }
  }

  function reRenderMain() {
    const main = container.querySelector("#tools-main");
    if (main) { main.innerHTML = renderMain(); bindEvents(); }
  }

  function loadHarFile(file) {
    if (!file.name.endsWith(".har") && !file.name.endsWith(".json")) {
      showLog([`ERROR: The file must be .har or .json (selected: ${file.name})`]);
      return;
    }
    const reader = new FileReader();
    reader.onload = e => {
      const content = e.target.result;
      try { JSON.parse(content); }
      catch { showLog(["ERROR: File bukan JSON valid."]); return; }
      harFile = { name: file.name, content };
      clearPreview();
      reRenderMain();
    };
    reader.readAsText(file);
  }

  function showLog(lines) {
    const logEl = container.querySelector("#tools-log");
    if (!logEl) return;
    logEl.hidden = !lines.length;
    const hasError = lines.some(l => l.startsWith("ERROR"));
    logEl.style.borderLeft = hasError ? "3px solid var(--color-danger)" : "";
    logEl.style.color = hasError ? "var(--color-danger)" : "";
    logEl.textContent = lines.join("\n");
  }

  async function runTool() {
    const runBtn = container.querySelector("#tools-run-btn");
    const outputEl = container.querySelector("#tools-output");
    const copyBtn = container.querySelector("#tools-copy-btn");
    if (!outputEl) return;

    // Gather input
    let input;
    if (activeTool.hasDropZone) {
      if (harInputMode === "paste") {
        const inputEl = container.querySelector("#tools-input");
        input = inputEl?.value ?? "";
        if (!input.trim()) { showLog(["ERROR: Input is empty."]); return; }
        try { JSON.parse(input); } catch (e) { showLog([`ERROR: Bukan JSON valid — ${e.message}`]); return; }
      } else {
        if (!harFile) { showLog(["ERROR: Choose a .har file first."]); return; }
        input = harFile.content;
      }
    } else {
      const inputEl = container.querySelector("#tools-input");
      input = inputEl?.value ?? "";
      if (!input.trim()) { showLog(["ERROR: Input is empty."]); return; }
    }

    if (runBtn) { runBtn.disabled = true; runBtn.textContent = "Processing…"; }
    outputEl.value = "";
    if (copyBtn) copyBtn.hidden = true;
    const applyHidden = container.querySelector("#tools-apply-btn");
    if (applyHidden) applyHidden.hidden = true;
    showLog([]);

    try {
      const result = await callTool(activeTool.id, input, getOptions());

      // Store HAR preview BEFORE re-render so the tab shows the count
      if (activeTool.id === "harConverter" && result.entries?.length) {
        harPreview = result.entries;
        selectedPreviewIdx = 0;
        try { harRawEntries = JSON.parse(input).log.entries; } catch { harRawEntries = null; }
        reRenderMain(); // DOM replaced here — must re-query elements below
      }

      // Always re-query after potential reRenderMain
      const outEl = container.querySelector("#tools-output");
      const cpBtn = container.querySelector("#tools-copy-btn");
      if (outEl) outEl.value = result.output ?? "";
      showLog(result.log ?? []);
      if (cpBtn) cpBtn.hidden = !result.output;
      // Tool melaporkan ERROR: hasilnya tidak ditawarkan untuk ditulis ke editor
      updateApplyButton(Boolean(result.output) && !(result.log ?? []).some((line) => String(line).startsWith("ERROR")));
    } catch (err) {
      showLog([`ERROR: ${err.message}`]);
    } finally {
      // runBtn may have been replaced by reRenderMain — re-query
      const freshBtn = container.querySelector("#tools-run-btn");
      const btn = freshBtn ?? runBtn;
      if (btn) {
        btn.disabled = false;
        btn.textContent = activeTool.runLabel;
      }
    }
  }

  render();
}
