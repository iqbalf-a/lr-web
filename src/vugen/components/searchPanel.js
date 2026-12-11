/**
 * Search panel — right-panel tab that shows clickable Find All results.
 * Supports scope: file (current), selection, project (all files).
 * Multi-file results are grouped by file with sticky headers.
 */

/**
 * @param {HTMLElement} container
 * @returns {{
 *   populate: (matches: object[], query: string) => void,
 *   setGoToHandler: (fn: (file: string, line: number, from: number, to: number) => void) => void,
 *   setRunHandler: (fn: (text: string, opts: object, scope: string) => Promise<object[]>) => void,
 * }}
 */
export function createSearchPanel(container) {
  container.innerHTML = `
    <div class="flex h-full flex-col">
      <div class="flex shrink-0 items-center gap-1.5 border-b border-[#232a33] px-2 py-2">
        <input id="spInput" type="text" placeholder="Search…" autocomplete="off" spellcheck="false"
          class="flex-1 min-w-0 h-7 rounded-[3px] border border-[#2a3644] bg-[#0e1116] px-2 font-mono text-[11.5px] text-[#e6edf3] outline-none placeholder:text-[#5b6572] focus:border-[#61afef]" />
        <button id="spCaseBtn" title="Match Case" class="sp-opt h-7 px-1.5 rounded-[3px] border border-transparent text-[11px] text-[#7d8896] hover:bg-[#1e2734] hover:text-[#abb2bf]">Aa</button>
        <button id="spReBtn"   title="Use RegExp" class="sp-opt h-7 px-1.5 rounded-[3px] border border-transparent text-[11px] text-[#7d8896] hover:bg-[#1e2734] hover:text-[#abb2bf]">.*</button>
        <button id="spRunBtn"  title="Find All"
          class="h-7 shrink-0 rounded-[3px] border border-[#61afef44] bg-[#61afef1a] px-2.5 text-[11px] text-[#61afef] hover:bg-[#61afef30]">Find</button>
      </div>
      <div class="flex shrink-0 items-center gap-1 border-b border-[#232a33] px-2 py-1">
        <span class="shrink-0 text-[10px] text-[#5b6572]">in:</span>
        <button class="sp-sco on" data-sp-scope="file"      title="Search in current file">File</button>
        <button class="sp-sco"    data-sp-scope="selection" title="Search in selection">Selection</button>
        <button class="sp-sco"    data-sp-scope="project"   title="Search all project files">Project</button>
      </div>
      <div id="spStatus" class="hidden shrink-0 border-b border-[#232a33] px-3 py-1 font-mono text-[11px] text-[#5b6572]"></div>
      <div id="spResults" class="min-h-0 flex-1 overflow-y-auto"></div>
    </div>
  `;

  const inputEl   = container.querySelector("#spInput");
  const caseBtn   = container.querySelector("#spCaseBtn");
  const reBtn     = container.querySelector("#spReBtn");
  const runBtn    = container.querySelector("#spRunBtn");
  const statusEl  = container.querySelector("#spStatus");
  const resultsEl = container.querySelector("#spResults");
  const scopeBtns = container.querySelectorAll("[data-sp-scope]");

  scopeBtns.forEach(btn => btn.addEventListener("click", () => {
    scopeBtns.forEach(b => b.classList.remove("on"));
    btn.classList.add("on");
  }));

  function getScope() { return container.querySelector("[data-sp-scope].on")?.dataset.spScope ?? "file"; }

  function toggleOpt(btn) {
    const on = btn.classList.toggle("on");
    btn.classList.toggle("border-[#61afef55]", on);
    btn.classList.toggle("bg-[#61afef22]", on);
    btn.classList.toggle("text-[#61afef]", on);
  }

  caseBtn.addEventListener("click", () => toggleOpt(caseBtn));
  reBtn.addEventListener("click",   () => toggleOpt(reBtn));

  let _goTo = null;

  function _escHtml(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function _highlight(lineText, colStart, colEnd) {
    const before = _escHtml(lineText.slice(0, colStart));
    const match  = _escHtml(lineText.slice(colStart, colEnd));
    const after  = _escHtml(lineText.slice(colEnd));
    return `${before}<mark class="sp-mark">${match}</mark>${after}`;
  }

  function _matchRow(m, idx) {
    const lead = m.lineText.length - m.lineText.trimStart().length;
    return `
      <button type="button" class="sp-row w-full text-left px-2.5 py-1.5 hover:bg-[#1a2030] border-b border-[#1c2330] font-mono" data-idx="${idx}">
        <div class="flex items-baseline gap-2 leading-none">
          <span class="text-[10px] text-[#5b6572] shrink-0 w-[3ch] text-right">${m.line}</span>
          <span class="text-[11.5px] text-[#abb2bf] truncate">${_highlight(m.lineText.trim(), Math.max(0, m.colStart - lead), Math.max(0, m.colEnd - lead))}</span>
        </div>
      </button>
    `;
  }

  /**
   * Populate the results list.
   * Matches with a `file` field are grouped by file with sticky headers.
   * @param {object[]} matches
   * @param {string} query
   */
  function populate(matches, query) {
    if (!matches.length) {
      statusEl.textContent = query ? `No results for "${query}"` : "No results.";
      statusEl.classList.remove("hidden");
      resultsEl.innerHTML = "";
      return;
    }

    statusEl.textContent = `${matches.length} result${matches.length === 1 ? "" : "s"} for "${query}"`;
    statusEl.classList.remove("hidden");

    const isMultiFile = matches.some(m => m.file);

    if (isMultiFile) {
      const byFile = new Map();
      for (const m of matches) {
        if (!byFile.has(m.file)) byFile.set(m.file, []);
        byFile.get(m.file).push(m);
      }

      resultsEl.innerHTML = [...byFile.entries()].map(([filePath, rows]) => {
        const fileName = filePath.split(/[\\/]/).pop() ?? filePath;
        const rowsHtml = rows.map(m => {
          const idx = matches.indexOf(m);
          return _matchRow(m, idx);
        }).join("");
        return `
          <div class="sp-file-header sticky top-0 z-10 flex items-center gap-2 border-b border-[#1c2330] bg-[#141922] px-2.5 py-1">
            <span class="min-w-0 flex-1 truncate font-mono text-[10px] text-[#5b8db8]" title="${_escHtml(filePath)}">${_escHtml(fileName)}</span>
            <span class="shrink-0 text-[10px] text-[#5b6572]">${rows.length}</span>
          </div>
          ${rowsHtml}
        `;
      }).join("");
    } else {
      resultsEl.innerHTML = matches.map((m, i) => _matchRow(m, i)).join("");
    }

    resultsEl.querySelectorAll(".sp-row").forEach(btn => {
      btn.addEventListener("click", () => {
        const idx = parseInt(btn.dataset.idx, 10);
        const m = matches[idx];
        _goTo?.(m.file ?? null, m.line, m.from, m.to);
        resultsEl.querySelectorAll(".sp-row").forEach(b => b.classList.remove("bg-[#1e2d40]"));
        btn.classList.add("bg-[#1e2d40]");
      });
    });
  }

  /**
   * Wire a callback to navigate to a result.
   * @param {(file: string|null, line: number, from: number, to: number) => void} fn
   */
  function setGoToHandler(fn) {
    _goTo = fn;
  }

  /**
   * Wire the Find button to call fn(text, opts, scope) → Promise<matches[]>.
   * @param {(text: string, opts: {caseSensitive: boolean, useRegexp: boolean}, scope: string) => Promise<object[]>} fn
   */
  function setRunHandler(fn) {
    async function run() {
      const text = inputEl.value.trim();
      const scope = getScope();
      if (!text) { resultsEl.innerHTML = ""; statusEl.classList.add("hidden"); return; }
      statusEl.innerHTML = `<span class="inline-flex items-center gap-1.5"><svg class="animate-spin" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><circle cx="12" cy="12" r="10" stroke-opacity=".3"/><path d="M12 2a10 10 0 0 1 10 10"/></svg>${scope === "project" ? "Searching all files\u2026" : "Searching\u2026"}</span>`;
      statusEl.classList.remove("hidden");
      resultsEl.innerHTML = "";
      runBtn.disabled = true;
      try {
        const matches = await fn(text, { caseSensitive: caseBtn.classList.contains("on"), useRegexp: reBtn.classList.contains("on") }, scope);
        populate(matches, text);
      } catch (e) {
        statusEl.textContent = `Search error: ${e?.message ?? e}`;
      } finally {
        runBtn.disabled = false;
      }
    }
    runBtn.addEventListener("click", run);
    inputEl.addEventListener("keydown", e => { if (e.key === "Enter") run(); });
  }

  // inject styles once
  if (!document.getElementById("_spStyle")) {
    const s = document.createElement("style");
    s.id = "_spStyle";
    s.textContent = `
      .sp-mark{background:rgba(97,175,239,.25);color:#61afef;border-radius:2px;font-weight:600}
      .sp-sco{background:none;border:1px solid transparent;border-radius:3px;color:#7d8896;cursor:pointer;font-size:10px;padding:2px 6px;line-height:1.4}
      .sp-sco:hover{background:#2d3748;color:#abb2bf}
      .sp-sco.on{border-color:#61afef55;background:#61afef22;color:#61afef}
    `;
    document.head.appendChild(s);
  }

  return { populate, setGoToHandler, setRunHandler };
}
