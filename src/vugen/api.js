/**
 * Klien tipis untuk API di bawah /api.
 *
 * @param {string} path
 * @param {RequestInit} [init]
 */
export async function requestJson(path, init = {}) {
  const res = await fetch(path, {
    ...init,
    headers: { Accept: "application/json", ...(init.headers ?? {}) },
  });

  const text = await res.text();
  /** @type {any} */
  let data = null;
  if (text !== "") {
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`Response is not JSON (HTTP ${res.status}).`);
    }
  }

  if (!res.ok) {
    // `status` ikut dibawa supaya pemanggil bisa membedakan, mis. 409 = konflik Save.
    throw Object.assign(new Error(data?.error ?? `Request failed (HTTP ${res.status}).`), { status: res.status });
  }
  return data;
}

/** Raw fetch untuk body biner */
export async function requestRaw(path, init = {}) {
  const res = await fetch(path, {
    ...init,
    headers: { ...(init.headers ?? {}) },
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `Request failed (HTTP ${res.status}).`);
  }
  return res.arrayBuffer();
}

export function getHealth() {
  return requestJson("/api/health");
}

/**
 * @param {string} scriptPath
 */
export function openProject(scriptPath) {
  return requestJson(`/api/project?path=${encodeURIComponent(scriptPath)}`);
}

/**
 * @param {string} scriptPath
 * @param {string} file
 */
export function readFile(scriptPath, file) {
  return requestJson(`/api/file?path=${encodeURIComponent(scriptPath)}&file=${encodeURIComponent(file)}`);
}

/**
 * `baseMtimeMs` = mtime file saat dibuka; server menjawab 409 bila file sudah diubah orang lain
 * sejak itu. `force: true` tetap menimpa.
 *
 * @param {{ path: string, file: string, text: string, baseMtimeMs?: number, force?: boolean }} payload
 */
export function saveFile({ path, file, text, baseMtimeMs, force }) {
  return requestJson("/api/file", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, file, text, baseMtimeMs, force }),
  });
}

/**
 * @param {{ path: string, name: string, changes: Record<string, string> }} payload
 */
export function saveParameterSetting({ path, name, changes }) {
  return requestJson("/api/parameter", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, name, changes }),
  });
}

/**
 * Simpan timeout / HttpErrorsAsWarnings ke default.cfg [WEB].
 * @param {{ path: string, changes: Record<string, number|boolean> }} payload
 */
export function saveRuntimeSettings({ path, changes }) {
  return requestJson("/api/runtime-settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, changes }),
  });
}

/**
 * @param {{ path: string, name: string, type: string, [key: string]: unknown }} payload
 */
export function addParameter(payload) {
  return requestJson("/api/parameter", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function deleteParameter({ path, name }) {
  return requestJson("/api/parameter", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, name }),
  });
}

/**
 * @param {string} scriptPath
 * @param {Object} options
 */
export function startRun(scriptPath, options) {
  return requestJson("/api/run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: scriptPath, options }),
  });
}

/**
 * @param {string} runId
 */
export function stopRun(runId) {
  return requestJson(`/api/run/${runId}/stop`, { method: "POST" });
}

export function resumeRun(runId) {
  return requestJson(`/api/run/${encodeURIComponent(runId)}/resume`, { method: "POST" });
}

/**
 * @param {string} runId
 * @param {string} scriptPath
 */
export function getRun(runId, scriptPath) {
  return requestJson(`/api/run/${runId}?path=${encodeURIComponent(scriptPath)}`);
}

/**
 * @param {string} runId
 * @param {string} scriptPath
 * @param {(event: {type: string, data: any, ts: number}) => void} onEvent
 * @returns {Promise<EventSource>}
 */
export function getRunEvents(runId, scriptPath, onEvent) {
  return new Promise((resolve, reject) => {
    const url = `/api/run/${runId}/events?path=${encodeURIComponent(scriptPath)}`;
    const es = new EventSource(url);
    let opened = false;
    // Track count of history-eligible events (server excludes lineAt/stepPending from replay)
    const EPHEMERAL = new Set(["lineAt", "stepPending"]);
    let historyCount = 0;
    let replaySkip = 0;

    es.onopen = () => {
      replaySkip = historyCount;
      if (!opened) { opened = true; resolve(es); }
    };
    es.onerror = (err) => {
      if (!opened) { es.close(); reject(err); return; }
      if (es.readyState === EventSource.CLOSED) return;
      // browser EventSource auto-reconnects; onopen resets replaySkip
    };

    ["step", "stepPending", "lineAt", "log", "transaction", "iterationStart", "iterationEnd", "started", "done", "stopped", "error", "paused"].forEach(type => {
      es.addEventListener(type, (e) => {
        try {
          if (!EPHEMERAL.has(type)) {
            historyCount++;
            if (historyCount <= replaySkip) return;
          }
          onEvent({ type, data: e.data ? JSON.parse(e.data) : {}, ts: Date.now() });
        } catch {
          // ignore parse errors
        }
      });
    });
  });
}

export function getSession() {
  return requestJson("/api/session");
}

/** @param {string} profile */
export function login(profile) {
  return requestJson("/api/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ profile }),
  });
}

export function logout() {
  return requestJson("/api/session", { method: "DELETE" });
}

export function fetchProfileList() {
  return requestJson("/api/profiles");
}

/** @param {string} name */
export function addProfile(name) {
  return requestJson("/api/profiles", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
}

/** @param {string} name */
export function removeProfile(name) {
  return requestJson(`/api/profiles/${encodeURIComponent(name)}`, { method: "DELETE" });
}

/** Daftar project VuGen yang diatur admin: `{ projects: [{name, root}], defaultProject, source }`. */
export function fetchProjects() {
  return requestJson("/api/projects");
}

/** @param {string} [project] kosong = project default */
export function fetchLibraryChannels(project) {
  return requestJson(`/api/library${project ? `?project=${encodeURIComponent(project)}` : ""}`);
}

/**
 * @param {string} channel
 * @param {string} [project] kosong = project default
 */
export function fetchLibraryScripts(channel, project) {
  const query = new URLSearchParams({ channel });
  if (project) query.set("project", project);
  return requestJson(`/api/library?${query}`);
}

/**
 * @param {string} tool
 * @param {string} input
 * @param {object} [options]
 */
export function callTool(tool, input, options = {}) {
  return requestJson("/api/tools", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tool, input, options }),
  });
}

/** @param {{ path: string, name: string }} payload */
export function addAction({ path, name }) {
  return requestJson("/api/action", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, name }),
  });
}

/** @param {{ path: string, oldName: string, newName: string }} payload */
export function renameAction({ path, oldName, newName }) {
  return requestJson("/api/action/rename", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, oldName, newName }),
  });
}

/** @param {{ path: string, actions: string[] }} payload */
export function setActionOrder({ path, actions }) {
  return requestJson("/api/action/order", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, actions }),
  });
}

/**
 * GET request with query params, returns arrayBuffer
 * @param {string} path
 * @param {{ params?: Record<string, string> }} options
 */
export async function apiGet(path, { params } = {}) {
  const url = new URL(path, window.location.origin);
  if (params) {
    Object.entries(params).forEach(([k, v]) => url.searchParams.append(k, v));
  }
  const res = await fetch(url, { headers: { Accept: "application/octet-stream" } });
  if (!res.ok) throw new Error(`GET ${path} failed: ${res.status}`);
  return res.arrayBuffer();
}
