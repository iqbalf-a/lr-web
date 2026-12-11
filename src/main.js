/**
 * LR Web — shell: top bar bersama, login profile, dan router mode.
 *
 * Hash: #/vugen (default) dan #/analysis/<halaman>. Tiap mode dipasang sekali saat pertama kali
 * dibuka (template + import() main.js-nya) lalu tetap hidup: pindah mode hanya menyembunyikan
 * container, jadi file yang terbuka di editor maupun result yang sudah di-load tidak hilang.
 * CodeMirror tidak dimuat sampai VuGen dibuka; Chart.js tidak dimuat sampai Analysis dibuka.
 *
 * Author: Moh. Iqbal Firman Ardiansyah
 */

import { showProfilePicker, currentProfile, signOut } from "./shell/profile.js";
import { getProfile, setProfile } from "./shell/session.js";

const DEFAULT_MODE = "vugen";

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Gagal memuat ${src}`));
    document.head.append(script);
  });
}

const MODES = {
  vugen: {
    template: () => import("./vugen/template.js"),
    main: () => import("./vugen/main.js"),
  },
  analysis: {
    template: () => import("./analysis/template.js"),
    // Chart.js UMD (global `Chart`) dipakai charts.js; harus ada sebelum main.js Analysis jalan.
    before: () => (window.Chart ? Promise.resolve() : loadScript("/vendor/chart.umd.min.js")),
    main: () => import("./analysis/main.js"),
  },
};

const mounted = new Map();
const scrollByMode = {};
let activeMode = null;

function modeFromHash() {
  const match = location.hash.match(/^#\/?(vugen|analysis)(?:\/|$)/);
  return match ? match[1] : null;
}

function mount(mode) {
  if (!mounted.has(mode)) {
    mounted.set(mode, (async () => {
      const container = document.getElementById(`mode-${mode}`);
      const { template } = await MODES[mode].template();
      container.innerHTML = template;
      await MODES[mode].before?.();
      await MODES[mode].main();
    })());
  }
  return mounted.get(mode);
}

async function showMode(mode) {
  if (mode === activeMode) return;
  if (activeMode) scrollByMode[activeMode] = window.scrollY;
  activeMode = mode;

  document.body.dataset.mode = mode;
  for (const name of Object.keys(MODES)) {
    document.getElementById(`mode-${name}`).hidden = name !== mode;
  }
  document.querySelectorAll("#mode-tabs a").forEach((link) => {
    if (link.dataset.mode === mode) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  document.title = mode === "analysis" ? "LR Web · Analysis" : "LR Web · VuGen";

  try {
    await mount(mode);
  } catch (error) {
    mounted.delete(mode);
    document.getElementById(`mode-${mode}`).innerHTML =
      `<p style="padding:24px;font:13px monospace;color:#ff6b6b">Gagal memuat mode ${mode}: ${String(error?.message ?? error)}</p>`;
    console.error(error);
    return;
  }
  if (activeMode !== mode) return;
  window.scrollTo({ top: scrollByMode[mode] ?? 0 });
  window.dispatchEvent(new CustomEvent("lr-web:mode", { detail: mode }));
}

function route() {
  const mode = modeFromHash();
  if (mode) {
    // Tab mode mengingat halaman terakhirnya (mis. #/analysis/tps), supaya kembali ke mode itu
    // tidak me-reset ke halaman default.
    document.querySelector(`#mode-tabs a[data-mode="${mode}"]`)?.setAttribute("href", location.hash);
    void showMode(mode);
    return;
  }
  // Bookmark lama lra-web (#/tps, #/errors, ...) diarahkan ke halaman Analysis yang sama.
  const legacy = location.hash.replace(/^#\/?/, "");
  location.replace(legacy ? `#/analysis/${legacy}` : `#/${DEFAULT_MODE}`);
}

// ── Profile widget (top bar) ────────────────────────────────────────────────────────────────────

const widget = document.getElementById("profile-widget");

function renderProfileWidget() {
  const name = getProfile() ?? "";
  widget.innerHTML = `
    <div class="relative">
      <button id="shellProfileBtn" type="button" aria-haspopup="menu" aria-controls="shellProfileMenu" aria-expanded="false"
        class="flex h-7 items-center gap-2 rounded-[3px] border border-[#2a3644] bg-[#1b212b] pl-1.5 pr-2.5 hover:border-[#3d4f63]">
        <span class="flex h-5 w-5 items-center justify-center rounded-full bg-[#2a3420] font-mono text-[9px] font-bold uppercase text-[#d2a24c]"></span>
        <span data-name class="font-mono text-[12px] font-medium text-[#e6edf3]"></span>
        <svg width="8" height="5" viewBox="0 0 8 5" fill="currentColor" class="text-[#5b6572]" aria-hidden="true"><path d="M0 0.5L4 4.5L8 0.5H0Z"/></svg>
      </button>
      <div id="shellProfileMenu" hidden role="menu" aria-label="Profile actions"
        class="absolute right-0 top-full z-50 mt-1.5 w-44 rounded-[4px] border border-[#2a3644] bg-[#141922] shadow-[0_12px_32px_rgba(0,0,0,0.5)]">
        <div class="border-b border-[#232a33] px-3 py-2">
          <div class="text-[10px] font-semibold text-[#5b6572]">Signed in as</div>
          <div data-name class="mt-0.5 font-mono text-[13px] font-semibold text-[#d2a24c]"></div>
        </div>
        <div class="py-1" role="group">
          <button type="button" role="menuitem" data-action="switch"
            class="w-full px-3 py-2 text-left text-[12px] text-[#c9d1d9] hover:bg-[#1e2734] hover:text-[#e6edf3]">Switch Profile</button>
          <button type="button" role="menuitem" data-action="logout"
            class="w-full px-3 py-2 text-left text-[12px] text-[#7d8896] hover:bg-[#1e2734] hover:text-red-400">Sign Out</button>
        </div>
      </div>
    </div>`;
  widget.querySelectorAll("[data-name]").forEach((el) => { el.textContent = name; });
  widget.querySelector("#shellProfileBtn > span").textContent = name.slice(0, 2).toUpperCase();

  const button = widget.querySelector("#shellProfileBtn");
  const menu = widget.querySelector("#shellProfileMenu");
  const setOpen = (open) => {
    menu.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
  };
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    setOpen(menu.hidden);
  });
  menu.addEventListener("click", async (event) => {
    const action = event.target.closest("[data-action]")?.dataset.action;
    if (!action) return;
    setOpen(false);
    await signOut();
    await pickProfile();
  });
}

document.addEventListener("pointerdown", (event) => {
  const menu = document.getElementById("shellProfileMenu");
  if (menu && !menu.hidden && !widget.contains(event.target)) {
    menu.hidden = true;
    document.getElementById("shellProfileBtn")?.setAttribute("aria-expanded", "false");
  }
}, { capture: true });

document.addEventListener("keydown", (event) => {
  const menu = document.getElementById("shellProfileMenu");
  if (event.key === "Escape" && menu && !menu.hidden) {
    menu.hidden = true;
    event.stopPropagation();
  }
}, { capture: true });

async function pickProfile() {
  setProfile(await showProfilePicker());
  renderProfileWidget();
}

// Admin bisa membuka cache result dari profile picker ("Buka"). Event itu ditangani Analysis;
// kalau Analysis belum pernah dibuka, pasang dulu lalu kirim ulang event-nya.
window.addEventListener("open-cache", (event) => {
  if (mounted.has("analysis") && modeFromHash() === "analysis") return;
  event.stopImmediatePropagation();
  const key = event.detail;
  location.hash = "#/analysis";
  mount("analysis").then(() => {
    window.dispatchEvent(new CustomEvent("open-cache", { detail: key }));
  });
});

// ── Boot ────────────────────────────────────────────────────────────────────────────────────────

window.addEventListener("hashchange", route);

(async () => {
  const profile = await currentProfile();
  if (profile) {
    setProfile(profile);
    renderProfileWidget();
  } else {
    await pickProfile();
  }
  route();
})();
