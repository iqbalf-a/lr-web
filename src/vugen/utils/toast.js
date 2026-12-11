let container;

function getContainer() {
  if (container) return container;
  container = document.createElement("div");
  container.id = "toast-container";
  Object.assign(container.style, {
    position: "fixed",
    bottom: "16px",
    right: "16px",
    zIndex: "9999",
    display: "flex",
    flexDirection: "column-reverse",
    gap: "6px",
    pointerEvents: "none",
    maxWidth: "360px",
  });
  document.body.appendChild(container);
  return container;
}

const COLORS = {
  error: { bg: "#2d1215", border: "#6b3434", text: "#f08a8a", icon: "\u2716" },
  warn:  { bg: "#2d2a15", border: "#6b5a2a", text: "#e3c664", icon: "\u26A0" },
  info:  { bg: "#152030", border: "#2a4a6b", text: "#7db8f0", icon: "\u2139" },
  ok:    { bg: "#152d1e", border: "#2f6b4a", text: "#7ddba1", icon: "\u2714" },
};

/**
 * @param {string} message
 * @param {"error"|"warn"|"info"|"ok"} [level="info"]
 * @param {number} [durationMs=4000]
 */
export function toast(message, level = "info", durationMs = 4000) {
  const c = COLORS[level] ?? COLORS.info;
  const el = document.createElement("div");
  Object.assign(el.style, {
    display: "flex",
    alignItems: "flex-start",
    gap: "8px",
    padding: "8px 12px",
    border: `1px solid ${c.border}`,
    borderRadius: "4px",
    background: c.bg,
    color: c.text,
    fontSize: "12px",
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
    lineHeight: "1.4",
    pointerEvents: "auto",
    opacity: "0",
    transform: "translateY(8px)",
    transition: "opacity 150ms, transform 150ms",
    cursor: "pointer",
    wordBreak: "break-word",
  });
  el.textContent = `${c.icon} ${message}`;
  el.addEventListener("click", () => dismiss(el));
  getContainer().appendChild(el);

  requestAnimationFrame(() => {
    el.style.opacity = "1";
    el.style.transform = "translateY(0)";
  });

  if (durationMs > 0) {
    setTimeout(() => dismiss(el), durationMs);
  }
  return el;
}

function dismiss(el) {
  el.style.opacity = "0";
  el.style.transform = "translateY(8px)";
  setTimeout(() => el.remove(), 160);
}
