// src/shell/profile.js — layar pilih profile bersama VuGen + Analysis (asal: lra-web src/profile.js).
// Admin bisa mengelola profile, project VuGen, dan cache result Analysis dari sini.
// Author: Moh. Iqbal Firman Ardiansyah
import { escapeHtml } from "../shared/html.js";
const CARD = "border border-line rounded-[3px] bg-raised text-fg cursor-pointer";
const INPUT = "h-8 flex-1 px-2.5 border border-line rounded-[3px] bg-raised text-fg text-[12.5px]";

async function api(path, init) {
  const response = await fetch(path, init);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
  return payload;
}

const post = (path, body) => api(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const put = (path, body) => api(path, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const formatSize = (bytes) => (bytes >= 2 ** 30 ? `${(bytes / 2 ** 30).toFixed(2)} GB` : `${(bytes / 2 ** 20).toFixed(1)} MB`);

const PAGE_SIZE = 10;
const ADMIN_TABS = [["profiles", "Profiles"], ["projects", "VuGen projects"], ["caches", "Result caches"], ["server", "Server"]];
let adminTab = "profiles";
let overlay = null;
let cachePage = 0;
const selected = new Set();

const formatDuration = (sec) => {
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  return d ? `${d}d ${h}h ${m}m` : h ? `${h}h ${m}m` : `${m}m ${sec % 60}s`;
};

// Isi tab Server: ringkasan aplikasi, memori/disk, folder data, dan run VuGen yang sedang jalan.
function statusHtml(status) {
  const { app, memory, cpu, disk, storage, runs, scriptRoots, projects } = status;
  const row = (label, value, title = "") => `
    <div class="flex gap-3 px-3 py-1.5 font-mono text-[11.5px]">
      <span class="w-36 shrink-0 text-muted">${label}</span>
      <span class="min-w-0 flex-1 truncate text-fg" title="${escapeHtml(title || String(value))}">${value}</span>
    </div>`;
  const group = (title, rows) => `
    <div class="${CARD} cursor-default">
      <div class="border-b border-line px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.08em] text-muted">${title}</div>
      <div class="py-1">${rows.join("")}</div>
    </div>`;
  const usedDisk = disk ? disk.totalBytes - disk.freeBytes : 0;
  const folder = (label, info) => row(label, `${formatSize(info.bytes)}${info.approx ? "+" : ""} <span class="text-dim">· ${info.files} files · ${escapeHtml(info.path)}</span>`, info.path);
  const runRows = runs.length
    ? runs.map((run) => `
      <div class="flex items-center gap-3 px-3 py-1.5 font-mono text-[11.5px]">
        <span class="w-20 shrink-0 text-accent">${escapeHtml(run.profile)}</span>
        <span class="min-w-0 flex-1 truncate" title="${escapeHtml(run.scriptDir)}">${escapeHtml(run.scriptDir.split(/[\\/]/).filter(Boolean).pop() ?? run.scriptDir)}</span>
        <span class="shrink-0 text-muted">${formatDuration(Math.max(0, Math.round((Date.now() - run.startedAt) / 1000)))}</span>
        ${run.stopRequested ? `<span class="shrink-0 text-dim">stopping…</span>`
          : `<button data-stop-run="${escapeHtml(run.runId)}" class="shrink-0 text-[11px] text-muted hover:text-danger cursor-pointer">Stop</button>`}
      </div>`)
    : [`<p class="px-3 py-1.5 text-[12px] text-muted">No VuGen runs are running.</p>`];
  return `<div class="space-y-3">
    ${group(`Running VuGen runs - ${runs.length}`, runRows)}
    ${group("Application", [
      row("Version", escapeHtml(app.version ?? "-")),
      row("Uptime", `${formatDuration(app.uptimeSec)} <span class="text-dim">· since ${new Date(app.startedAt).toLocaleString("en-GB")}</span>`),
      row("Listening on", escapeHtml(`${app.host}:${app.port}`)),
      row("Server", escapeHtml(`${app.hostname} · ${app.platform}`)),
      row("Node.js", escapeHtml(`${app.node} · pid ${app.pid}`)),
      row("App folder", escapeHtml(app.cwd)),
    ])}
    ${group("Resources", [
      row("Process memory", `${formatSize(memory.rssBytes)} <span class="text-dim">· heap ${formatSize(memory.heapUsedBytes)}</span>`),
      row("System memory", `${formatSize(memory.systemTotalBytes - memory.systemFreeBytes)} used of ${formatSize(memory.systemTotalBytes)}`),
      row("CPU", escapeHtml(`${cpu.count} × ${cpu.model}`)),
      row("Disk (app drive)", disk ? `${formatSize(disk.freeBytes)} free of ${formatSize(disk.totalBytes)} <span class="text-dim">· ${Math.round((usedDisk / disk.totalBytes) * 100)}% used</span>` : "unknown"),
    ])}
    ${group("Data folders", [
      folder("VuGen cache", storage.vugenCache),
      folder("Analysis caches", storage.analysisCache),
      folder("Uploads (temp)", storage.uploads),
    ])}
    ${group("VuGen access", [
      row("Allowed roots", scriptRoots.length ? escapeHtml(scriptRoots.join("; ")) : `<span class="text-danger">any folder (LR_WEB_SCRIPT_ROOTS not set)</span>`, scriptRoots.join("; ")),
      row("Projects", escapeHtml(`${projects.count} · default ${projects.defaultProject ?? "-"} · from ${projects.source === "file" ? "projects.json" : projects.source === "env" ? ".env" : "nowhere"}`)),
    ])}
  </div>`;
}

// `prefetched` dipakai ganti halaman supaya tidak membaca ulang semua metadata cache dari server.
async function render(admin, done, prefetched) {
  const profiles = prefetched?.profiles ?? (await api("/api/profiles")).profiles;
  const caches = prefetched?.caches ?? (admin ? (await api("/api/admin/caches")).caches : []);
  const projectConfig = prefetched?.projectConfig ?? (admin ? await api("/api/projects") : null);
  const totalBytes = caches.reduce((sum, c) => sum + c.bytes, 0);
  const pages = Math.max(1, Math.ceil(caches.length / PAGE_SIZE));
  cachePage = Math.min(cachePage, pages - 1);
  const pageCaches = caches.slice(cachePage * PAGE_SIZE, (cachePage + 1) * PAGE_SIZE);
  for (const key of selected) if (!caches.some((c) => c.key === key)) selected.delete(key);
  const showError = (message) => {
    const el = overlay.querySelector("[data-error]");
    el.textContent = message;
    el.hidden = false;
  };
  const guard = (fn) => async (...args) => { try { await fn(...args); } catch (e) { showError(e.message); } };

  overlay.innerHTML = `
    <div class="min-h-full flex items-center justify-center p-4">
      <div class="w-full ${admin ? "max-w-180" : "max-w-120"}">
        <div class="mb-6 text-center">
          <div class="text-[22px] font-bold tracking-tight">LR Web</div>
          <div class="mt-1 text-[11px] text-muted font-mono">${admin ? "Admin" : "Select a profile"}</div>
        </div>
        ${admin ? `
          <div role="tablist" aria-label="Admin sections" class="mb-4 flex border-b border-line">${ADMIN_TABS.map(([key, label]) => `
            <button type="button" role="tab" data-tab="${key}" aria-selected="${key === adminTab}"
              class="-mb-px cursor-pointer border-b-2 px-3 py-2 text-[12px] font-medium ${key === adminTab ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg-soft"}">
              ${label}<span class="ml-1.5 font-mono text-[10.5px] text-dim">${{ profiles: profiles.length, projects: projectConfig.projects.length, caches: caches.length }[key] ?? ""}</span>
            </button>`).join("")}</div>
          <div data-tab-panel="profiles" ${adminTab === "profiles" ? "" : "hidden"}>
          <div class="mb-4 space-y-1.5">${profiles.map((p) => `
            <div class="flex items-center justify-between ${CARD} px-3 py-1.5 cursor-default">
              <span class="text-[12.5px] font-mono">${escapeHtml(p)}</span>
              <button data-del="${escapeHtml(p)}" class="text-[11px] text-muted hover:text-danger cursor-pointer">Delete</button>
            </div>`).join("") || `<p class="text-center text-[12px] text-muted">No profiles yet. Add one with the form below.</p>`}</div>
          <div class="flex gap-2">
            <input data-new placeholder="new profile name" spellcheck="false" class="${INPUT}">
            <button data-add class="h-8 px-3 ${CARD} text-[12px] font-medium">Add</button>
          </div>
          <p class="mt-1.5 text-[11px] text-dim">Profiles are labels for whose runs and result caches are whose; there are no passwords.</p>
          </div>
          <div data-tab-panel="projects" ${adminTab === "projects" ? "" : "hidden"}>
            <div class="mb-1.5 flex items-center justify-between text-[10px] uppercase tracking-[0.08em] text-muted font-mono">
              <span>VuGen projects</span>
              <span>${projectConfig.source === "file"
                ? `<button data-proj-reset class="uppercase hover:text-danger cursor-pointer" title="Delete projects.json and use VUGEN_PROJECTS from .env">Reset to .env</button>`
                : projectConfig.source === "env" ? "from .env" : ""}</span>
            </div>
            <div class="space-y-1.5">${projectConfig.projects.map((p) => `
              <div class="flex items-center gap-3 ${CARD} px-3 py-1.5 cursor-default">
                <input type="radio" name="proj-default" data-proj-default="${escapeHtml(p.name)}" ${p.name === projectConfig.defaultProject ? "checked" : ""}
                  title="Default project for Browse" class="shrink-0 cursor-pointer">
                <div class="min-w-0 flex-1 text-[11.5px] font-mono">
                  <div>${escapeHtml(p.name)}${p.name === projectConfig.defaultProject ? ` <span class="text-[10px] text-accent">default</span>` : ""}</div>
                  <div class="truncate text-muted" title="${escapeHtml(p.root)}">${escapeHtml(p.root)}</div>
                </div>
                <button data-proj-del="${escapeHtml(p.name)}" class="shrink-0 text-[11px] text-muted hover:text-danger cursor-pointer">Delete</button>
              </div>`).join("") || `<p class="text-center text-[12px] text-muted">No projects yet. The VuGen Browse button needs at least one.</p>`}</div>
            <div class="mt-2 flex gap-2">
              <input data-proj-name placeholder="name, e.g. kopra" spellcheck="false" class="${INPUT} max-w-32">
              <input data-proj-root placeholder="root folder, e.g. C:/document/script" spellcheck="false" class="${INPUT} font-mono">
              <button data-proj-add class="h-8 px-3 ${CARD} text-[12px] font-medium">Add</button>
            </div>
            <p class="mt-1.5 text-[11px] text-dim">The root folder holds channel folders, each with script folders. The default project opens first in Browse and on the VuGen start page.</p>
          </div>
          <div data-tab-panel="caches" ${adminTab === "caches" ? "" : "hidden"}>
            <div class="mb-1.5 flex items-center justify-between text-[10px] uppercase tracking-[0.08em] text-muted font-mono">
              <span>Analysis result caches - ${caches.length} item, ${formatSize(totalBytes)}</span>
              ${caches.length ? `<span class="flex gap-3">
                <button data-del-sel class="uppercase hover:text-danger cursor-pointer disabled:opacity-40 disabled:cursor-default disabled:hover:text-inherit"></button>
                <button data-del-all class="uppercase hover:text-danger cursor-pointer">Delete all</button>
              </span>` : ""}
            </div>
            ${caches.length ? `<label class="mb-1.5 flex items-center gap-2 text-[11px] text-muted cursor-pointer font-mono">
              <input type="checkbox" data-sel-page> Select all on this page
            </label>` : ""}
            <div class="space-y-1.5">${pageCaches.map((c) => `
              <div class="flex items-center gap-3 ${CARD} px-3 py-1.5 cursor-default">
                <input type="checkbox" data-sel="${c.key}" ${selected.has(c.key) ? "checked" : ""} class="shrink-0 cursor-pointer">
                <div class="min-w-0 flex-1 text-[11.5px] font-mono">
                  <div class="truncate" title="${escapeHtml(c.label)}">${escapeHtml(c.label) || c.key}</div>
                  <div class="text-muted">${escapeHtml(c.owners.join(", ") || "(no owner)")} - ${formatSize(c.bytes)} - ${new Date(c.modified).toLocaleString("en-GB")}</div>
                </div>
                <button data-open-cache="${c.key}" class="shrink-0 text-[11px] text-accent hover:underline cursor-pointer">Open</button>
                <button data-del-cache="${c.key}" class="shrink-0 text-[11px] text-muted hover:text-danger cursor-pointer">Delete</button>
              </div>`).join("") || `<p class="text-center text-[12px] text-muted">No caches.</p>`}</div>
            ${pages > 1 ? `<div class="mt-2 flex items-center justify-center gap-3 text-[11px] text-muted font-mono">
              <button data-page="-1" ${cachePage === 0 ? "disabled" : ""} class="cursor-pointer hover:text-fg disabled:opacity-40 disabled:cursor-default">&lt; Previous</button>
              <span>Page ${cachePage + 1} / ${pages}</span>
              <button data-page="1" ${cachePage === pages - 1 ? "disabled" : ""} class="cursor-pointer hover:text-fg disabled:opacity-40 disabled:cursor-default">Next &gt;</button>
            </div>` : ""}
          </div>
          <div data-tab-panel="server" ${adminTab === "server" ? "" : "hidden"}>
            <div class="mb-1.5 flex items-center justify-between text-[10px] uppercase tracking-[0.08em] text-muted font-mono">
              <span>Server status</span>
              <button data-status-refresh class="uppercase hover:text-fg cursor-pointer">Refresh</button>
            </div>
            <div data-status class="text-[12px] text-muted">Loading…</div>
          </div>
          <div class="mt-5 text-center"><button data-back class="text-[11px] text-muted hover:text-fg cursor-pointer font-mono">Continue as a regular user</button></div>
        ` : `
          <div class="mb-6 grid grid-cols-3 gap-3">${profiles.map((p) => `
            <button data-pick="${escapeHtml(p)}" class="${CARD} px-3 py-3.5 text-[12.5px] hover:border-accent font-mono">${escapeHtml(p)}</button>`).join("")}</div>
          <div class="border-t border-line pt-4">
            <div class="mb-1.5 text-[10px] uppercase tracking-[0.08em] text-muted font-mono">Admin</div>
            <div class="flex gap-2">
              <input data-admin placeholder="type admin and press Enter" spellcheck="false" class="${INPUT}">
              <button data-admin-go class="h-8 px-3 ${CARD} text-[12px] font-medium">Sign in</button>
            </div>
          </div>
        `}
        <p data-error hidden class="mt-3 text-[11.5px] text-danger"></p>
      </div>
    </div>`;

  const on = (selector, event, fn) => overlay.querySelector(selector)?.addEventListener(event, guard(fn));
  const onEnter = (selector, fn) => on(selector, "keydown", (e) => e.key === "Enter" && fn());

  overlay.querySelectorAll("[data-pick]").forEach((btn) => btn.addEventListener("click", guard(async () => {
    const { profile } = await post("/api/session", { profile: btn.dataset.pick });
    overlay.hidden = true;
    done(profile);
  })));
  overlay.querySelectorAll("[data-del]").forEach((btn) => btn.addEventListener("click", guard(async () => {
    await api(`/api/profiles/${encodeURIComponent(btn.dataset.del)}`, { method: "DELETE" });
    await render(true, done);
  })));

  const deleteCaches = async (keys) => {
    const failures = [];
    for (const key of keys) {
      try {
        await api(`/api/admin/caches/${key}`, { method: "DELETE" });
        selected.delete(key);
      } catch (e) {
        failures.push(e.message);
      }
    }
    await render(true, done);
    if (failures.length) showError(`Failed to delete ${failures.length} cache(s): ${failures[0]}`);
  };

  const syncSelection = () => {
    const delSel = overlay.querySelector("[data-del-sel]");
    if (delSel) {
      delSel.textContent = `Delete selected (${selected.size})`;
      delSel.disabled = !selected.size;
    }
    const all = overlay.querySelector("[data-sel-page]");
    if (all) all.checked = pageCaches.every((c) => selected.has(c.key));
  };
  overlay.querySelectorAll("[data-sel]").forEach((box) => box.addEventListener("change", () => {
    if (box.checked) selected.add(box.dataset.sel); else selected.delete(box.dataset.sel);
    syncSelection();
  }));
  overlay.querySelector("[data-sel-page]")?.addEventListener("change", (e) => {
    for (const c of pageCaches) if (e.target.checked) selected.add(c.key); else selected.delete(c.key);
    overlay.querySelectorAll("[data-sel]").forEach((box) => { box.checked = e.target.checked; });
    syncSelection();
  });
  syncSelection();
  overlay.querySelectorAll("[data-page]").forEach((btn) => btn.addEventListener("click", () => {
    cachePage += Number(btn.dataset.page);
    render(true, done, { profiles, caches, projectConfig });
  }));
  overlay.querySelectorAll("[data-open-cache]").forEach((btn) => btn.addEventListener("click", () => {
    overlay.hidden = true;
    done("admin");
    window.dispatchEvent(new CustomEvent("open-cache", { detail: btn.dataset.openCache }));
  }));
  on("[data-del-sel]", "click", async () => {
    if (confirm(`Delete ${selected.size} selected cache(s)? This removes them for all their owners.`)) await deleteCaches([...selected]);
  });
  overlay.querySelectorAll("[data-del-cache]").forEach((btn) => btn.addEventListener("click", guard(async () => {
    const cache = caches.find((c) => c.key === btn.dataset.delCache);
    const owners = cache?.owners.join(", ") || "(no owner)";
    if (confirm(`Delete cache "${cache?.label || btn.dataset.delCache}"? This removes it for all its owners: ${owners}.`)) await deleteCaches([btn.dataset.delCache]);
  })));
  on("[data-del-all]", "click", async () => {
    if (confirm(`Delete all ${caches.length} caches (${formatSize(totalBytes)})? Every user will have to upload or load their results again.`)) await deleteCaches(caches.map((c) => c.key));
  });

  // Tab admin: cukup sembunyikan/tampilkan panel, isi tab lain tidak perlu dimuat ulang.
  const showTab = (key) => {
    adminTab = key;
    overlay.querySelectorAll("[data-tab]").forEach((tab) => {
      const active = tab.dataset.tab === key;
      tab.setAttribute("aria-selected", String(active));
      tab.classList.toggle("border-accent", active);
      tab.classList.toggle("text-fg", active);
      tab.classList.toggle("border-transparent", !active);
      tab.classList.toggle("text-muted", !active);
    });
    overlay.querySelectorAll("[data-tab-panel]").forEach((panel) => { panel.hidden = panel.dataset.tabPanel !== key; });
    if (key === "server") void loadStatus();
  };
  overlay.querySelectorAll("[data-tab]").forEach((tab) => tab.addEventListener("click", () => showTab(tab.dataset.tab)));

  const loadStatus = guard(async () => {
    const box = overlay.querySelector("[data-status]");
    if (!box) return;
    box.innerHTML = statusHtml(await api("/api/admin/status"));
    box.querySelectorAll("[data-stop-run]").forEach((btn) => btn.addEventListener("click", guard(async () => {
      if (!confirm(`Stop run ${btn.dataset.stopRun}?`)) return;
      await api(`/api/admin/runs/${encodeURIComponent(btn.dataset.stopRun)}/stop`, { method: "POST" });
      await loadStatus();
    })));
  });
  on("[data-status-refresh]", "click", loadStatus);
  if (admin && adminTab === "server") void loadStatus();

  // Project VuGen: setiap perubahan menyimpan seluruh daftar ke projects.json lewat PUT.
  const saveProjects = async (projects, defaultProject) => {
    await put("/api/projects", { projects, defaultProject });
    await render(true, done);
  };
  const addProject = async () => {
    const name = overlay.querySelector("[data-proj-name]").value.trim().toLowerCase();
    const root = overlay.querySelector("[data-proj-root]").value.trim();
    if (!name || !root) throw new Error("Fill in both the project name and its root folder.");
    if (projectConfig.projects.some((p) => p.name === name)) throw new Error(`Project "${name}" already exists.`);
    const first = !projectConfig.projects.length;
    await saveProjects([...projectConfig.projects, { name, root }], first ? name : projectConfig.defaultProject);
  };
  on("[data-proj-add]", "click", addProject);
  onEnter("[data-proj-root]", addProject);
  overlay.querySelectorAll("[data-proj-default]").forEach((radio) => radio.addEventListener("change", guard(async () => {
    await saveProjects(projectConfig.projects, radio.dataset.projDefault);
  })));
  overlay.querySelectorAll("[data-proj-del]").forEach((btn) => btn.addEventListener("click", guard(async () => {
    const name = btn.dataset.projDel;
    if (!confirm(`Remove project "${name}" from VuGen? Its folder on the server is not touched.`)) return;
    const rest = projectConfig.projects.filter((p) => p.name !== name);
    await saveProjects(rest, projectConfig.defaultProject === name ? rest[0]?.name : projectConfig.defaultProject);
  })));
  on("[data-proj-reset]", "click", async () => {
    if (!confirm("Delete the saved project list (projects.json) and use VUGEN_PROJECTS from .env again?")) return;
    await api("/api/projects", { method: "DELETE" });
    await render(true, done);
  });

  const addProfile = async () => {
    await post("/api/profiles", { name: overlay.querySelector("[data-new]").value });
    await render(true, done);
  };
  on("[data-add]", "click", addProfile);
  onEnter("[data-new]", addProfile);

  const enterAdmin = async () => {
    if (overlay.querySelector("[data-admin]").value.trim().toLowerCase() !== "admin") throw new Error("Only 'admin' is accepted here.");
    await post("/api/session", { profile: "admin" });
    await render(true, done);
  };
  on("[data-admin-go]", "click", enterAdmin);
  onEnter("[data-admin]", enterAdmin);

  on("[data-back]", "click", async () => {
    await api("/api/session", { method: "DELETE" });
    await render(false, done);
  });
}

// Resolve dengan nama profile begitu user memilih salah satu.
export function showProfilePicker() {
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.className = "fixed inset-0 z-300 overflow-y-auto bg-surface text-fg";
    // Dipakai bersama VuGen dan Analysis: font diset di sini, bukan diwarisi dari body mode Analysis.
    overlay.style.fontFamily = "var(--font-sans)";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "Select a profile");
    document.body.appendChild(overlay);
  }
  overlay.hidden = false;
  return new Promise((resolve) => { render(false, resolve); });
}

export async function currentProfile() {
  try {
    return (await api("/api/session")).profile;
  } catch {
    return null;
  }
}

export const signOut = () => api("/api/session", { method: "DELETE" });
