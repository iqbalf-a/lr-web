// Markup mode Analysis (asal: index.html lra-web). Dipasang sekali ke #mode-analysis oleh src/main.js
// sebelum src/analysis/main.js dimuat. Perubahan dari aslinya: link sidebar memakai prefix
// #/analysis/, sidebar & toolbar bergeser di bawah top bar bersama (--shell-h), #status menjadi
// #lraStatus (#status dipakai VuGen), dan profile bar pindah ke top bar bersama.
export const template = `  <div class="app-shell">
    <!-- ── Sidebar ── -->
    <nav id="sidebar" class="sidebar fixed bottom-0 top-(--shell-h) left-0 w-55 flex flex-col border-r border-line bg-surface overflow-y-auto z-10" aria-label="Section navigation">
      <div class="px-5 pt-4.5 pb-3.5 border-b border-line text-[13px] font-bold tracking-[0.02em]">Analysis</div>
      <ul class="sidebar-nav flex-1 py-2.5 overflow-y-auto">
<li><a href="#/analysis/overview" data-page="overview" class="block px-5 py-1.75 border-l-2 border-transparent text-[12.5px] font-medium text-muted hover:text-fg">Overview</a></li>
        <li><a href="#/analysis/vusers" data-page="vusers" class="block px-5 py-1.75 border-l-2 border-transparent text-[12.5px] font-medium text-muted hover:text-fg">VUsers Overall</a></li>
        <li><a href="#/analysis/transactions" data-page="transactions" class="block px-5 py-1.75 border-l-2 border-transparent text-[12.5px] font-medium text-muted hover:text-fg">Transactions Summary (BP)</a></li>
        <li><a href="#/analysis/transactions-rps" data-page="transactions-rps" class="block px-5 py-1.75 border-l-2 border-transparent text-[12.5px] font-medium text-muted hover:text-fg">Transactions Summary (RPS_)</a></li>
        <li><a href="#/analysis/response-time" data-page="response-time" class="block px-5 py-1.75 border-l-2 border-transparent text-[12.5px] font-medium text-muted hover:text-fg">Response Time By Transaction</a></li>
        <li><a href="#/analysis/response-time-api" data-page="response-time-api" class="block px-5 py-1.75 border-l-2 border-transparent text-[12.5px] font-medium text-muted hover:text-fg">Response Time By API</a></li>
<li><a href="#/analysis/tps" data-page="tps" class="block px-5 py-1.75 border-l-2 border-transparent text-[12.5px] font-medium text-muted hover:text-fg">TPS</a></li>
        <li><a href="#/analysis/tps-detail" data-page="tps-detail" class="block px-5 py-1.75 border-l-2 border-transparent text-[12.5px] font-medium text-muted hover:text-fg">TPS Detail</a></li>
        <li><a href="#/analysis/tps-overall" data-page="tps-overall" class="block px-5 py-1.75 border-l-2 border-transparent text-[12.5px] font-medium text-muted hover:text-fg">TPS Overall</a></li>
<li><a href="#/analysis/rps" data-page="rps" class="block px-5 py-1.75 border-l-2 border-transparent text-[12.5px] font-medium text-muted hover:text-fg">RPS</a></li>
        <li><a href="#/analysis/rps-overall" data-page="rps-overall" class="block px-5 py-1.75 border-l-2 border-transparent text-[12.5px] font-medium text-muted hover:text-fg">RPS Overall</a></li>
        <li><a href="#/analysis/infrastructure-cpu" data-page="infrastructure-cpu" class="block px-5 py-1.75 border-l-2 border-transparent text-[12.5px] font-medium text-muted hover:text-fg">SiteScope CPU</a></li>
        <li><a href="#/analysis/infrastructure-memory" data-page="infrastructure-memory" class="block px-5 py-1.75 border-l-2 border-transparent text-[12.5px] font-medium text-muted hover:text-fg">SiteScope Memory</a></li>
        <li><a href="#/analysis/lg-health" data-page="lg-health" class="block px-5 py-1.75 border-l-2 border-transparent text-[12.5px] font-medium text-muted hover:text-fg">Load Generator Summary</a></li>
        <li><a href="#/analysis/lg-cpu" data-page="lg-cpu" class="block px-5 py-1.75 border-l-2 border-transparent text-[12.5px] font-medium text-muted hover:text-fg">Load Generator CPU</a></li>
        <li><a href="#/analysis/lg-memory" data-page="lg-memory" class="block px-5 py-1.75 border-l-2 border-transparent text-[12.5px] font-medium text-muted hover:text-fg">Load Generator Memory</a></li>
        <li><a href="#/analysis/lg-disk" data-page="lg-disk" class="block px-5 py-1.75 border-l-2 border-transparent text-[12.5px] font-medium text-muted hover:text-fg">Load Generator Disk</a></li>
        <li><a href="#/analysis/errors" data-page="errors" class="block px-5 py-1.75 border-l-2 border-transparent text-[12.5px] font-medium text-muted hover:text-fg">Errors</a></li>
      </ul>
    </nav>

    <div class="main-col ml-55">
      <!-- ── Toolbar ── -->
      <header id="toolbar" class="sticky top-(--shell-h) z-5 border-b border-line bg-surface px-5 py-2.5">
        <div class="flex flex-wrap items-end gap-2.5">
          <div class="flex-1 min-w-80" data-admin-only hidden>
            <label for="resultPath" class="block text-[10px] text-muted mb-0.75 font-medium tracking-[0.08em] uppercase font-mono">Raw result path</label>
            <input
              id="resultPath"
              placeholder="C:\\path\\to\\RawResults_XX"
              spellcheck="false"
              class="w-full h-7.5 px-2.25 border border-line rounded-[3px] bg-raised text-fg font-[inherit] text-[13px] font-mono"
            >
          </div>
          <button id="loadBtn" data-admin-only hidden class="inline-flex items-center justify-center gap-1.5 h-7.5 min-w-20.5 px-3 border border-accent rounded-[3px] bg-accent text-on-accent font-[inherit] text-[12px] font-bold tracking-[0.01em] cursor-pointer"><svg class="size-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10v6"/><path d="m9 13 3-3 3 3"/></svg>Load Result</button>
          <input id="zipInput" type="file" accept=".zip" hidden>
          <button id="uploadBtn" type="button" title="Choose a raw result ZIP, or drop a ZIP file anywhere on this page" class="inline-flex items-center justify-center gap-1.5 h-7.5 min-w-20.5 px-3 border border-accent rounded-[3px] bg-accent text-on-accent font-[inherit] text-[12px] font-bold tracking-[0.01em] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"><svg class="size-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M4 20h16"/></svg>Upload ZIP</button>
          <button id="exportXlsxBtn" type="button" disabled title="Load a result first to export" class="inline-flex items-center justify-center gap-1.5 h-7.5 min-w-20.5 px-3 border border-line rounded-[3px] bg-raised text-fg font-[inherit] text-[12px] font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"><svg class="size-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="m7 11 5 5 5-5"/><path d="M4 20h16"/></svg>Export XLSX</button>
          <button id="exportHtmlBtn" type="button" disabled title="Load a result first to export" class="inline-flex items-center justify-center gap-1.5 h-7.5 min-w-20.5 px-3 border border-line rounded-[3px] bg-raised text-fg font-[inherit] text-[12px] font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"><svg class="size-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M8 13h8M8 17h5"/></svg>Export Report</button>
        </div>

        <div class="flex flex-wrap items-end gap-2.5 mt-2">
          <div class="w-24">
            <label for="startTime" class="block text-[10px] text-muted mb-0.75 font-medium tracking-[0.08em] uppercase font-mono">Start</label>
            <input id="startTime" value="00:00:00" inputmode="numeric" class="w-full h-7.5 px-2.25 border border-line rounded-[3px] bg-raised text-fg font-[inherit] text-[13px] font-mono">
          </div>
          <div class="w-24">
            <label for="endTime" class="block text-[10px] text-muted mb-0.75 font-medium tracking-[0.08em] uppercase font-mono">End</label>
            <input id="endTime" value="" placeholder="All" inputmode="numeric" class="w-full h-7.5 px-2.25 border border-line rounded-[3px] bg-raised text-fg font-[inherit] text-[13px] font-mono">
          </div>
          <button id="applyTimeBtn" type="button" class="h-7.5 min-w-20.5 px-3 border border-accent rounded-[3px] bg-accent text-on-accent font-[inherit] text-[12px] font-bold cursor-pointer">Apply Filter</button>
          <button id="resetTimeBtn" type="button" class="h-7.5 min-w-20.5 px-3 border border-line rounded-[3px] bg-raised text-fg font-[inherit] text-[12px] font-medium cursor-pointer">Reset Filter</button>
          <div class="w-30">
            <label for="tpsGranularity" class="block text-[10px] text-muted mb-0.75 font-medium tracking-[0.08em] uppercase font-mono">Granularity (s)</label>
            <input id="tpsGranularity" type="number" value="4" min="1" step="1" inputmode="numeric" class="w-full h-7.5 px-2.25 border border-line rounded-[3px] bg-raised text-fg font-[inherit] text-[13px] font-mono">
          </div>
          <button id="applyTpsGranularityBtn" type="button" class="h-7.5 min-w-20.5 px-3 border border-line rounded-[3px] bg-raised text-fg font-[inherit] text-[12px] font-medium cursor-pointer">Apply Granularity</button>
          <button id="resetTpsGranularityBtn" type="button" class="h-7.5 min-w-20.5 px-3 border border-line rounded-[3px] bg-raised text-fg font-[inherit] text-[12px] font-medium cursor-pointer">Reset Default</button>
          <div class="text-[11px] text-muted font-mono">Time format: HH:MM:SS</div>
        </div>

        <div class="flex flex-wrap items-end gap-2.5 mt-2">
          <div class="flex-1 min-w-55">
            <label for="groupFilter" class="block text-[10px] text-muted mb-0.75 font-medium tracking-[0.08em] uppercase font-mono">Filter Group Name (Script Name)</label>
            <input id="groupFilter" type="text" placeholder="%mcm%" class="w-full h-7.5 px-2.25 border border-line rounded-[3px] bg-raised text-fg font-[inherit] text-[13px] font-mono">
          </div>
          <button id="applyGroupFilterBtn" type="button" class="h-7.5 min-w-20.5 px-3 border border-accent rounded-[3px] bg-accent text-on-accent font-[inherit] text-[12px] font-bold cursor-pointer">Apply</button>
          <button id="resetGroupFilterBtn" type="button" class="h-7.5 min-w-20.5 px-3 border border-line rounded-[3px] bg-raised text-fg font-[inherit] text-[12px] font-medium cursor-pointer">Reset</button>
<div class="text-[11px] text-muted font-mono">Use % as a wildcard. Example: %mcm%</div>
        </div>

        <div id="lraStatus" class="min-h-[18px] text-muted text-[11px] mt-2.5 font-mono"></div>
      </header>

      <!-- ── Page Outlet ── -->
      <main id="page-outlet" class="px-5 pt-4 w-full"></main>
    </div>
  </div>

  <div id="loadingOverlay" class="loading-overlay" hidden role="status" aria-live="polite">
    <div class="loading-card">
      <div id="loadingTitle" class="loading-title">Loading</div>
      <div class="loading-bar"><div id="loadingBarFill" class="loading-bar-fill"></div></div>
      <div class="loading-meta">
        <span id="loadingPhase">Preparing...</span>
        <span><span id="loadingPercent">0%</span> &middot; <span id="loadingElapsed">0.0s</span></span>
      </div>
    </div>
  </div>

  <div id="transactionModal" class="transaction-modal" hidden role="dialog" aria-modal="true" aria-labelledby="transactionModalTitle">
    <div class="transaction-modal-content">
      <div class="transaction-modal-header">
        <h2 id="transactionModalTitle">All Transactions</h2>
        <div class="flex items-center gap-2">
          <button id="copyTransactionModalBtn" type="button" class="panel-action-btn h-7 px-2.5 border border-line rounded-[3px] bg-raised text-muted text-[11px] cursor-pointer font-mono" aria-label="Copy all rows">Copy</button>
          <button id="closeTransactionModalBtn" type="button" class="panel-action-btn h-7 px-2.5 border border-line rounded-[3px] bg-raised text-muted text-[11px] cursor-pointer font-mono" aria-label="Close all transactions">Close</button>
        </div>
      </div>
      <div class="transaction-modal-table-wrap">
        <table id="transactionModalTable" class="w-full border-collapse text-[12.5px] font-mono">
          <thead>
            <tr>
              <th class="px-3.5 py-2.5 border-b border-line text-left text-muted text-[10.5px] tracking-[0.08em] uppercase whitespace-nowrap bg-surface cursor-pointer select-none" data-sort="name">Transaction <span class="sort-indicator text-accent"></span></th>
              <th class="px-3.5 py-2.5 border-b border-line text-left text-muted text-[10.5px] tracking-[0.08em] uppercase whitespace-nowrap bg-surface cursor-pointer select-none" data-sort="groupName">Group <span class="sort-indicator text-accent"></span></th>
              <th class="px-3.5 py-2.5 border-b border-line text-right text-muted text-[10.5px] tracking-[0.08em] uppercase whitespace-nowrap bg-surface cursor-pointer select-none" data-sort="min">Min (s) <span class="sort-indicator text-accent"></span></th>
              <th class="px-3.5 py-2.5 border-b border-line text-right text-muted text-[10.5px] tracking-[0.08em] uppercase whitespace-nowrap bg-surface cursor-pointer select-none" data-sort="avg">Avg (s) <span class="sort-indicator text-accent"></span></th>
              <th class="px-3.5 py-2.5 border-b border-line text-right text-muted text-[10.5px] tracking-[0.08em] uppercase whitespace-nowrap bg-surface cursor-pointer select-none" data-sort="max">Max (s) <span class="sort-indicator text-accent"></span></th>
              <th class="px-3.5 py-2.5 border-b border-line text-right text-muted text-[10.5px] tracking-[0.08em] uppercase whitespace-nowrap bg-surface cursor-pointer select-none" data-sort="stdDeviation">Std Deviation (s) <span class="sort-indicator text-accent"></span></th>
              <th class="px-3.5 py-2.5 border-b border-line text-right text-muted text-[10.5px] tracking-[0.08em] uppercase whitespace-nowrap bg-surface cursor-pointer select-none" data-sort="percentile90">P90 (s) <span class="sort-indicator text-accent"></span></th>
              <th class="px-3.5 py-2.5 border-b border-line text-right text-muted text-[10.5px] tracking-[0.08em] uppercase whitespace-nowrap bg-surface cursor-pointer select-none" data-sort="percentile95">P95 (s) <span class="sort-indicator text-accent"></span></th>
              <th class="px-3.5 py-2.5 border-b border-line text-right text-muted text-[10.5px] tracking-[0.08em] uppercase whitespace-nowrap bg-surface cursor-pointer select-none" data-sort="percentile99">P99 (s) <span class="sort-indicator text-accent"></span></th>
              <th class="px-3.5 py-2.5 border-b border-line text-right text-muted text-[10.5px] tracking-[0.08em] uppercase whitespace-nowrap bg-surface cursor-pointer select-none" data-sort="success">Success <span class="sort-indicator text-accent"></span></th>
              <th class="px-3.5 py-2.5 border-b border-line text-right text-muted text-[10.5px] tracking-[0.08em] uppercase whitespace-nowrap bg-surface cursor-pointer select-none" data-sort="fail">Fail <span class="sort-indicator text-accent"></span></th>
              <th class="px-3.5 py-2.5 border-b border-line text-right text-muted text-[10.5px] tracking-[0.08em] uppercase whitespace-nowrap bg-surface cursor-pointer select-none" data-sort="samples">Total <span class="sort-indicator text-accent"></span></th>
            </tr>
          </thead>
          <tbody id="transactionModalBody"></tbody>
        </table>
      </div>
    </div>
  </div>

  <div id="tpsModal" class="transaction-modal" hidden role="dialog" aria-modal="true" aria-labelledby="tpsModalTitle">
    <div class="transaction-modal-content">
      <div class="transaction-modal-header">
        <h2 id="tpsModalTitle">TPS Summary</h2>
        <div class="flex items-center gap-2">
          <button id="copyTpsModalBtn" type="button" class="panel-action-btn h-7 px-2.5 border border-line rounded-[3px] bg-raised text-muted text-[11px] cursor-pointer font-mono" aria-label="Copy all rows">Copy</button>
          <button id="closeTpsModalBtn" type="button" class="panel-action-btn h-7 px-2.5 border border-line rounded-[3px] bg-raised text-muted text-[11px] cursor-pointer font-mono" aria-label="Close TPS summary">Close</button>
        </div>
      </div>
      <div class="transaction-modal-table-wrap">
        <table id="tpsModalTable" class="w-full border-collapse text-[12.5px] font-mono">
          <thead>
            <tr id="tpsModalHead">
              <th class="px-3.5 py-2.5 border-b border-line text-left text-muted text-[10.5px] tracking-[0.08em] uppercase whitespace-nowrap bg-surface cursor-pointer select-none" data-sort="name">Transaction <span class="sort-indicator text-accent"></span></th>
              <th class="px-3.5 py-2.5 border-b border-line text-left text-muted text-[10.5px] tracking-[0.08em] uppercase whitespace-nowrap bg-surface cursor-pointer select-none" data-sort="groupName">Group <span class="sort-indicator text-accent"></span></th>
              <th class="px-3.5 py-2.5 border-b border-line text-right text-muted text-[10.5px] tracking-[0.08em] uppercase whitespace-nowrap bg-surface cursor-pointer select-none" data-sort="minTps">Min TPS <span data-granularity-suffix class="muted normal-case"></span> <span class="sort-indicator text-accent"></span></th>
              <th class="px-3.5 py-2.5 border-b border-line text-right text-muted text-[10.5px] tracking-[0.08em] uppercase whitespace-nowrap bg-surface cursor-pointer select-none" data-sort="avgTps">Avg TPS <span class="sort-indicator text-accent"></span></th>
              <th class="px-3.5 py-2.5 border-b border-line text-right text-muted text-[10.5px] tracking-[0.08em] uppercase whitespace-nowrap bg-surface cursor-pointer select-none" data-sort="maxTps">Max TPS <span data-granularity-suffix class="muted normal-case"></span> <span class="sort-indicator text-accent"></span></th>
              <th class="px-3.5 py-2.5 border-b border-line text-right text-muted text-[10.5px] tracking-[0.08em] uppercase whitespace-nowrap bg-surface cursor-pointer select-none" data-sort="points">Points <span class="sort-indicator text-accent"></span></th>
            </tr>
          </thead>
          <tbody id="tpsModalBody"></tbody>
        </table>
      </div>
    </div>
  </div>
`;
