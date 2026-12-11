const LS_KEY = "vugen_panel_widths";
const DEFAULTS = { left: 250, right: 340 };
const MIN = { left: 160, right: 200 };
const MIN_CENTER = 180;
const RESIZERS_WIDTH = 2;

function loadWidths() {
  try {
    const v = JSON.parse(localStorage.getItem(LS_KEY));
    if (v?.left > 0 && v?.right > 0) return v;
  } catch {
    // Nilai tersimpan rusak: pakai layout default.
  }
  return null;
}

function clampToViewport(left, right) {
  const maxBoth = window.innerWidth - MIN_CENTER - RESIZERS_WIDTH;
  if (left + right <= maxBoth) return { left, right };
  const ratio = maxBoth / (left + right);
  return {
    left: Math.max(MIN.left, Math.floor(left * ratio)),
    right: Math.max(MIN.right, Math.floor(right * ratio)),
  };
}

function persist(leftEl, rightEl) {
  localStorage.setItem(LS_KEY, JSON.stringify({
    left: leftEl.getBoundingClientRect().width,
    right: rightEl.getBoundingClientRect().width,
  }));
}

function attachDrag(handle, getStartWidth, applyDelta, onPersist) {
  handle.addEventListener("mousedown", e => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = getStartWidth();
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const onMove = e => { applyDelta(startW, e.clientX - startX); onPersist(); };
    const onUp = () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  });
}

export function initPanelResizer({ leftEl, rightEl, leftHandle, rightHandle, resetBtn }) {
  const raw = loadWidths() ?? DEFAULTS;
  const saved = clampToViewport(raw.left, raw.right);
  leftEl.style.width = saved.left + "px";
  rightEl.style.width = saved.right + "px";

  window.addEventListener("resize", () => {
    const clamped = clampToViewport(
      leftEl.getBoundingClientRect().width,
      rightEl.getBoundingClientRect().width,
    );
    leftEl.style.width = clamped.left + "px";
    rightEl.style.width = clamped.right + "px";
  });

  attachDrag(
    leftHandle,
    () => leftEl.getBoundingClientRect().width,
    (startW, dx) => { leftEl.style.width = Math.max(MIN.left, startW + dx) + "px"; },
    () => persist(leftEl, rightEl),
  );

  attachDrag(
    rightHandle,
    () => rightEl.getBoundingClientRect().width,
    (startW, dx) => { rightEl.style.width = Math.max(MIN.right, startW - dx) + "px"; },
    () => persist(leftEl, rightEl),
  );

  resetBtn?.addEventListener("click", () => {
    const clamped = clampToViewport(DEFAULTS.left, DEFAULTS.right);
    leftEl.style.width = clamped.left + "px";
    rightEl.style.width = clamped.right + "px";
    localStorage.removeItem(LS_KEY);
  });
}
