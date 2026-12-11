// Markup mode VuGen (asal: index.html vugen-web). Dipasang sekali ke #mode-vugen oleh src/main.js
// sebelum src/vugen/main.js dimuat, karena main.js mengambil elemen-elemennya saat modul dievaluasi.
// Profile dropdown dipindah ke top bar bersama (src/shell/).
export const template = `    <div class="flex h-[calc(100vh-var(--shell-h))] flex-col overflow-hidden">
      <!-- ── Header dua tier ── -->
      <header class="shrink-0 border-b border-[#232a33] bg-[#141922]">

        <!-- Tier 1: project / path zone -->
        <div class="flex items-center gap-2 border-b border-[#1a2030] px-4 py-1.5">

          <div class="mr-2 flex shrink-0 items-baseline gap-2">
            <span class="text-[13px] font-bold tracking-tight">VuGen</span>
            <span class="text-[10px] font-semibold text-[#7d8896]">run + snapshot</span>
          </div>

          <!-- Path zone: tampil saat belum ada project atau setelah klik Change -->
          <div id="pathZone" class="flex flex-1 items-center gap-1.5">
            <input
              id="scriptPath"
              list="scriptPathHistory"
              placeholder="C:\\path\\to\\script"
              spellcheck="false"
              class="h-7 min-w-0 flex-1 rounded-[3px] border border-[#232a33] bg-[#1b212b] px-2 font-mono text-[12px] text-[#e6edf3] outline-none placeholder:text-[#5b6572] focus:border-[#d2a24c]"
            />
            <datalist id="scriptPathHistory"></datalist>
            <button id="openBtn" type="button"
              class="h-7 shrink-0 cursor-pointer rounded-[3px] border border-[#2a3644] bg-transparent px-3 text-[12px] font-medium text-[#c9d1d9] hover:border-[#3d4f63] hover:text-[#e6edf3] focus-visible:outline focus-visible:outline-[#d2a24c]">
              Open
            </button>
            <button id="browseBtn" type="button" title="Select script from server library"
              class="flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-[3px] border border-transparent px-2 text-[12px] font-medium text-[#7d8896] hover:border-[#2a3644] hover:text-[#c9d1d9] disabled:cursor-not-allowed disabled:opacity-40">
              Browse
              <svg width="8" height="5" viewBox="0 0 8 5" fill="currentColor" aria-hidden="true"><path d="M0 0.5L4 4.5L8 0.5H0Z"/></svg>
            </button>
          </div>

          <!-- Project chip: tampil saat project sudah dibuka -->
          <div id="projectChip" hidden class="flex min-w-0 shrink items-center gap-0 overflow-hidden rounded-[3px] border border-[#2a3644]">
            <span id="projectChipName"
              class="flex h-7 min-w-0 flex-1 items-center truncate bg-[#1b212b] px-2.5 font-mono text-[12px] text-[#c9d1d9]">
            </span>
            <button id="changeProjectBtn" type="button"
              class="flex h-7 shrink-0 cursor-pointer items-center border-l border-[#2a3644] bg-[#141922] px-2.5 text-[11px] text-[#7d8896] hover:bg-[#1e2734] hover:text-[#c9d1d9]">
              Change
            </button>
          </div>

          <div class="ml-auto flex shrink-0 items-center gap-2 pl-2">
            <span id="status" data-state="checking" class="status-badge">…</span>
          </div>

        </div>

        <!-- Tier 2: run controls -->
        <div class="flex items-center gap-1.5 px-4 py-1.5">
          <button id="runBtn" type="button" disabled title="Run (F5)"
            class="flex h-8 cursor-pointer items-center gap-1.5 rounded-[3px] border border-[#d2a24c] bg-[#d2a24c] px-4 text-[12px] font-bold tracking-wide text-[#1c1200] hover:bg-[#e0b05a] disabled:cursor-not-allowed disabled:opacity-40">
            <svg width="9" height="10" viewBox="0 0 9 10" fill="currentColor" aria-hidden="true"><path d="M0 0.5L9 5L0 9.5V0.5Z"/></svg>
            Run
          </button>
          <button id="stopBtn" type="button" disabled title="Stop (Shift+F5)"
            class="flex h-8 items-center gap-1.5 rounded-[3px] border px-3 text-[12px] font-medium
                   border-red-900/70 text-red-400 hover:border-red-600 hover:text-red-300
                   disabled:cursor-not-allowed disabled:border-[#232a33] disabled:text-[#5b6572] disabled:opacity-30">
            <svg width="9" height="9" viewBox="0 0 9 9" fill="currentColor" aria-hidden="true"><rect width="9" height="9" rx="1"/></svg>
            Stop
          </button>
          <button id="resumeBtn" type="button" disabled
            class="h-8 rounded-[3px] border px-3 text-[12px] font-medium
                   border-[#d2a24c]/50 text-[#d2a24c] hover:border-[#d2a24c] hover:text-[#e0b05a]
                   disabled:cursor-not-allowed disabled:border-[#232a33] disabled:text-[#5b6572] disabled:opacity-30">
            Resume
          </button>

          <div class="mx-1 h-5 w-px shrink-0 bg-[#2a3644]"></div>

          <div class="relative">
            <button id="runSettingsBtn" type="button" aria-haspopup="dialog" aria-expanded="false" aria-controls="runSettingsPanel"
              class="flex h-8 max-w-[360px] cursor-pointer items-center gap-2 rounded-[3px] border border-[#232a33] bg-[#1b212b] px-3 text-[12px] font-medium hover:border-[#3a4553] aria-expanded:border-[#d2a24c]">
              <span class="shrink-0">Run settings</span>
              <span id="runSettingsSummary" class="min-w-0 truncate font-mono text-[10px] font-normal text-[#7d8896]"></span>
              <span class="shrink-0 text-[9px] text-[#7d8896]" aria-hidden="true">▾</span>
            </button>

            <div id="runSettingsPanel" role="dialog" aria-label="Run settings" tabindex="-1" hidden
              class="absolute left-0 top-full z-50 mt-1.5 max-h-[calc(100vh-90px)] w-[340px] overflow-y-auto rounded-[4px] border border-[#2a3644] bg-[#141922] shadow-[0_12px_32px_rgba(0,0,0,0.5)] outline-none">
              <p id="runSettingsLock" hidden class="border-b border-[#232a33] bg-[#1b212b] px-3 py-1.5 text-[11px] text-[#e3c664]">Locked while a run is in progress.</p>

              <div class="section-head border-b-0 pt-1">Iterations</div>
              <div class="px-3 pb-2">
                <label class="setting-row">
                  <span class="setting-text"><span class="setting-name">Iterations</span><span class="setting-hint">How many times Run Logic repeats.</span></span>
                  <input type="number" id="iterations" value="1" min="1" max="1000" class="ui-field w-20" />
                </label>
                <label class="setting-row">
                  <span class="setting-text"><span class="setting-name">Delay between iterations</span><span class="setting-hint">Pause before the next iteration, in ms.</span></span>
                  <input type="number" id="iterationDelay" value="0" min="0" max="60000" class="ui-field w-20" />
                </label>
                <label class="setting-row">
                  <span class="setting-text"><span class="setting-name">New user each iteration</span><span class="setting-hint">Start with fresh cookies and session.</span></span>
                  <input type="checkbox" id="newUserEachIteration" checked class="ui-toggle" />
                </label>
                <label class="setting-row">
                  <span class="setting-text"><span class="setting-name">Continue on error</span><span class="setting-hint">Keep running after HTTP errors or web_reg_find failures. Does not affect web_reg_save_param NotFound=Error, which always stops.</span></span>
                  <input type="checkbox" id="continueOnError" class="ui-toggle" />
                </label>
              </div>

              <div class="section-head border-t border-b-0 pt-1">Network</div>
              <div class="px-3 pb-2">
                <label class="setting-row">
                  <span class="setting-text"><span class="setting-name">Think time</span><span class="setting-hint">Run or skip lr_think_time pauses.</span></span>
                  <select id="thinkTime" class="ui-field w-24">
                    <option value="ignore">Ignore</option>
                    <option value="run">Run</option>
                  </select>
                </label>
                <label class="setting-row">
                  <span class="setting-text"><span class="setting-name">Insecure TLS</span><span class="setting-hint">Accept self-signed or invalid certificates.</span></span>
                  <input type="checkbox" id="insecureTLS" checked class="ui-toggle ui-toggle-warn" />
                </label>
              </div>

              <div class="section-head border-t border-b-0 pt-1">Timeouts &amp; HTTP <span id="rtsFile" class="ml-1 font-mono text-[10px] font-normal text-[#7d8896]"></span></div>
              <div class="px-3 pb-2">
                <label class="setting-row">
                  <span class="setting-text"><span class="setting-name">HTTP request connect timeout</span><span class="setting-hint">Seconds to wait for a connection (ConnectTimeout).</span></span>
                  <input type="number" id="rtsConnectTimeout" value="120" min="1" max="86400" class="ui-field w-20" data-rts="connectTimeout" />
                </label>
                <label class="setting-row">
                  <span class="setting-text"><span class="setting-name">HTTP request receive timeout</span><span class="setting-hint">Seconds to wait for the response (ReceiveTimeout).</span></span>
                  <input type="number" id="rtsReceiveTimeout" value="120" min="1" max="86400" class="ui-field w-20" data-rts="receiveTimeout" />
                </label>
                <label class="setting-row">
                  <span class="setting-text"><span class="setting-name">HTTP Keep-Alive timeout</span><span class="setting-hint">Seconds an idle connection is kept (KeepAliveTimeout).</span></span>
                  <input type="number" id="rtsKeepAliveTimeout" value="60" min="1" max="86400" class="ui-field w-20" data-rts="keepAliveTimeout" />
                </label>
                <label class="setting-row">
                  <span class="setting-text"><span class="setting-name">Step download timeout</span><span class="setting-hint">Max seconds for one step (PageDownloadTimeout).</span></span>
                  <input type="number" id="rtsPageDownloadTimeout" value="120" min="1" max="86400" class="ui-field w-20" data-rts="pageDownloadTimeout" />
                </label>
                <label class="setting-row">
                  <span class="setting-text"><span class="setting-name">Mark HTTP errors as warnings</span><span class="setting-hint">HTTP 4xx/5xx is logged as a warning and the step continues (HttpErrorsAsWarnings).</span></span>
                  <input type="checkbox" id="rtsHttpErrorsAsWarnings" class="ui-toggle" data-rts="httpErrorsAsWarnings" />
                </label>
                <p id="rtsNote" class="pt-1 text-[11px] text-[#7d8896]">Saved to default.cfg [WEB] when changed.</p>
              </div>
            </div>
          </div>

          <div class="ml-auto">
            <button id="layoutResetBtn" type="button" title="Reset panel widths to default"
              class="flex h-7 cursor-pointer items-center gap-1.5 rounded-[3px] border border-transparent px-2 text-[11px] text-[#5b6572] hover:border-[#2a3644] hover:text-[#c9d1d9]">
              <svg width="13" height="11" viewBox="0 0 13 11" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
                <rect x="0.75" y="0.75" width="2.5" height="9.5" rx="0.75"/>
                <rect x="5.25" y="0.75" width="2.5" height="9.5" rx="0.75"/>
                <rect x="9.75" y="0.75" width="2.5" height="9.5" rx="0.75"/>
              </svg>
              Reset layout
            </button>
          </div>
        </div>

      </header>

      <!-- ── Tiga area: kiri/kanan lebar bisa di-drag, tengah fleksibel ── -->
      <main class="flex min-h-0 flex-1">
        <!-- Kiri: tab Script (FileTree+Actions+Params) | tab Run (StepList) -->
        <aside id="panelLeft" class="flex min-h-0 shrink-0 flex-col border-r border-[#232a33] bg-[#121821]" style="width:250px">
          <!-- Left tab bar -->
          <div id="leftTabBar" class="flex h-8 shrink-0 items-stretch border-b border-[#232a33]" role="tablist" aria-label="Left panel tabs">
            <button type="button" data-left-tab="script"
              class="ui-tab flex-1 text-[11px]" role="tab" aria-selected="true">Script</button>
            <button type="button" data-left-tab="run"
              class="ui-tab flex-1 text-[11px]" role="tab" aria-selected="false">Run</button>
          </div>

          <!-- Script tab -->
          <div id="leftScriptSection" class="flex min-h-0 flex-1 flex-col">
            <div class="flex max-h-[38%] min-h-0 shrink-0 flex-col">
              <div class="section-head">Script Files</div>
              <div id="fileTree" class="min-h-0 flex-1 overflow-auto px-2 py-2 text-[12px] text-[#5b6572]">No folder opened.</div>
            </div>
            <div id="actionSection" hidden class="flex shrink-0 flex-col border-t border-[#232a33]" style="max-height:30%">
              <div class="section-head flex items-center justify-between">
                <span>Actions</span>
                <button id="addActionBtn" title="Add new action"
                  class="flex h-5 w-5 items-center justify-center rounded border border-[#2a3644] text-[#7d8896] hover:border-[#d2a24c] hover:text-[#e6edf3]">
                  <svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M7.75 2a.75.75 0 0 1 .75.75V7h4.25a.75.75 0 0 1 0 1.5H8.5v4.25a.75.75 0 0 1-1.5 0V8.5H2.75a.75.75 0 0 1 0-1.5H7V2.75A.75.75 0 0 1 7.75 2Z"/></svg>
                </button>
              </div>
              <div id="actionList" class="min-h-0 overflow-y-auto text-[12px]"></div>
            </div>
            <div id="paramsSectionBtn" hidden class="section-head border-t flex cursor-pointer items-center justify-between hover:bg-[#1a2030]">
              <span>Parameters</span>
              <svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor" class="text-[#5b6572]"><path d="M8 10.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z"/><path fill-rule="evenodd" d="M8 0a1 1 0 0 1 .894.553l.998 1.996a6.02 6.02 0 0 1 1.223.709l2.14-.535a1 1 0 0 1 1.098.48l1 1.732a1 1 0 0 1-.17 1.196l-1.55 1.55a6.13 6.13 0 0 1 0 1.638l1.55 1.55a1 1 0 0 1 .17 1.196l-1 1.732a1 1 0 0 1-1.097.48l-2.141-.534a6.02 6.02 0 0 1-1.223.708l-.998 1.996A1 1 0 0 1 8 16a1 1 0 0 1-.894-.553l-.998-1.996a6.02 6.02 0 0 1-1.223-.709l-2.14.535a1 1 0 0 1-1.098-.48l-1-1.732a1 1 0 0 1 .17-1.196l1.55-1.55a6.13 6.13 0 0 1 0-1.638L.617 5.13a1 1 0 0 1-.17-1.196l1-1.732a1 1 0 0 1 1.097-.48l2.141.534a6.02 6.02 0 0 1 1.223-.708L6.894.553A1 1 0 0 1 8 0Z"/></svg>
            </div>
          </div>

          <!-- Run tab -->
          <div id="leftRunSection" class="hidden min-h-0 flex-1 flex-col">
            <div id="stepList" class="min-h-0 flex-1 overflow-auto font-mono text-[12px] text-[#5b6572]"><div class="px-3 py-2">No run results yet.</div></div>
          </div>
        </aside>
        <div id="resizerLeft" class="w-1 shrink-0 cursor-col-resize bg-transparent hover:bg-[#d2a24c]/25 transition-colors" aria-hidden="true"></div>

        <!-- Tengah: Editor (tab per file) -->
        <section id="panelCenter" class="flex min-h-0 min-w-[180px] flex-1 flex-col bg-[#0e1116]">
          <div id="tabBar" class="flex h-9 shrink-0 items-center gap-1 border-b border-[#232a33] bg-[#141922] px-2"></div>
          <div id="paramBar" class="hidden shrink-0 border-b border-[#232a33] bg-[#10151c] px-3 py-1.5"></div>
          <div id="editor" class="min-h-0 flex-1 overflow-hidden">
            <div class="grid h-full place-items-center text-[12px] text-[#5b6572]">No file opened.</div>
          </div>
        </section>
        <div id="resizerRight" class="w-1 shrink-0 cursor-col-resize bg-transparent hover:bg-[#d2a24c]/25 transition-colors" aria-hidden="true"></div>

        <!-- Kanan: panel tab (Snapshot, Parameter, Log) -->
        <section id="panelRight" class="flex min-h-0 shrink-0 flex-col border-l border-[#232a33] bg-[#141922]" style="width:340px">
          <div id="panelTabBar" class="flex h-9 shrink-0 items-stretch overflow-x-auto border-b border-[#232a33] px-1" role="tablist" aria-label="Right panel tabs"></div>
          <div class="min-h-0 flex-1 overflow-hidden" id="panelContainer">
            <div id="snapshotPanel" class="h-full" role="tabpanel"></div>
            <div id="parameterPanel" class="h-full hidden" role="tabpanel"></div>
            <div id="logPanel" class="h-full hidden" role="tabpanel"></div>
            <div id="transactionsPanel" class="h-full hidden" role="tabpanel"></div>
            <div id="toolboxPanel" class="h-full hidden" role="tabpanel"></div>
            <div id="searchPanel" class="h-full hidden" role="tabpanel"></div>
            <div id="outlinePanel" class="h-full hidden" role="tabpanel"></div>
            <div id="toolsPanel" class="h-full hidden" role="tabpanel"></div>
          </div>
        </section>
      </main>
    </div>

  
`;
