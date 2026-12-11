// src/shared/dialog.js — dialog pilihan kecil (pengganti window.confirm untuk lebih dari 2 pilihan).
// Dipakai VuGen (konflik Save) dan bisa dipakai mode lain. Esc / klik di luar = pilihan "cancel".
// Author: Moh. Iqbal Firman Ardiansyah
import { escapeHtml } from "./html.js";

const BUTTON = "h-7.5 cursor-pointer rounded-[3px] border px-3 text-[12px] font-medium";
const VARIANT = {
  default: "border-line-strong bg-raised text-fg-soft hover:border-line-hover hover:text-fg",
  primary: "border-accent bg-accent text-on-accent font-bold",
  danger: "border-danger/60 bg-transparent text-danger hover:bg-danger/10",
};

/**
 * @param {{
 *   title: string,
 *   message: string,
 *   buttons: { label: string, value: string, variant?: "default"|"primary"|"danger" }[],
 *   cancelValue?: string,
 * }} options
 * @returns {Promise<string>} value tombol yang dipilih
 */
export function choose({ title, message, buttons, cancelValue = "cancel" }) {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "fixed inset-0 z-400 flex items-center justify-center bg-black/55 p-4";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", title);
    overlay.innerHTML = `
      <div class="w-full max-w-110 rounded-[4px] border border-line-strong bg-surface text-fg shadow-[0_12px_32px_rgba(0,0,0,0.5)]" style="font-family:var(--font-sans)">
        <div class="border-b border-line px-4 py-2.5 text-[13px] font-semibold">${escapeHtml(title)}</div>
        <div class="whitespace-pre-wrap px-4 py-3 text-[12.5px] leading-relaxed text-fg-soft">${escapeHtml(message)}</div>
        <div class="flex justify-end gap-2 border-t border-line px-4 py-2.5">
          ${buttons.map((b, i) => `<button type="button" data-i="${i}" class="${BUTTON} ${VARIANT[b.variant ?? "default"]}">${escapeHtml(b.label)}</button>`).join("")}
        </div>
      </div>`;

    const finish = (value) => {
      document.removeEventListener("keydown", onKey, true);
      overlay.remove();
      resolve(value);
    };
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      finish(cancelValue);
    };
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) finish(cancelValue);
      const button = event.target.closest("[data-i]");
      if (button) finish(buttons[Number(button.dataset.i)].value);
    });
    document.addEventListener("keydown", onKey, true);
    document.body.append(overlay);
    overlay.querySelector("[data-i]")?.focus();
  });
}
