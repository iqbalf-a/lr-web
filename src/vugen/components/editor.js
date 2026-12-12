/**
 * Editor CodeMirror 6 (mode C) untuk satu file aktif.
 *
 * Tab multi-file ditangani pemanggil (src/main.js): modul ini hanya menampilkan
 * satu dokumen dan melaporkan perubahan.
 */

import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { cpp } from "@codemirror/lang-cpp";
import { bracketMatching, ensureSyntaxTree, indentOnInput, syntaxTree } from "@codemirror/language";
import { highlightSelectionMatches } from "@codemirror/search";
import { Compartment, EditorState, RangeSet, RangeSetBuilder, StateEffect, StateField } from "@codemirror/state";
import { color as oneDarkPalette, oneDark, oneDarkHighlightStyle } from "@codemirror/theme-one-dark";
import { highlightTree } from "@lezer/highlight";
import {
  Decoration,
  EditorView,
  GutterMarker,
  MatchDecorator,
  ViewPlugin,
  drawSelection,
  gutter,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { beautifyC } from "../utils/beautify.js";
import { makeCompletionExtension } from "../utils/vugenComplete.js";
import { classColorMap, colorOfClasses, colorRuns } from "../utils/minimap.js";

// Warna dekorasi editor; dipakai juga oleh minimap supaya warnanya sama persis.
const VUGEN_FN_COLOR_VAR = "--color-info";
const VUGEN_FN_COLOR_FALLBACK = "#61afef";
const USER_FN_COLOR = "#e5c07b";
const PARAM_COLOR = "#7ee0a1";
/** Panggilan fungsi yang diwarnai khusus: lr_xxx dan web_xxx (VuGen) dan nama berawalan huruf besar (fungsi user) */
const FN_CALL_RE = /\b(lr_\w+|web_\w+|[A-Z]\w*)\s*(?=\()/g;

// ── Pending-line highlight ────────────────────────────────────────────────────
/** Set pending line (1-based) or null to clear */
const setPendingLine = StateEffect.define();

/** Stores a DecorationSet for the currently-pending line */
const pendingLineField = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    for (const effect of tr.effects) {
      if (!effect.is(setPendingLine)) continue;
      const lineNum = effect.value;
      if (!lineNum || lineNum < 1 || lineNum > tr.state.doc.lines) return Decoration.none;
      const line = tr.state.doc.line(lineNum);
      return Decoration.set([Decoration.line({ class: "cm-pending-line" }).range(line.from)]);
    }
    return deco.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
});

const PENDING_THEME = EditorView.baseTheme({
  ".cm-pending-line": {
    backgroundColor: "color-mix(in srgb, var(--color-accent) 30%, transparent) !important",
    boxShadow: "inset 3px 0 0 var(--color-accent)",
    animation: "cm-pending-pulse 1.2s ease-in-out infinite",
  },
  ".cm-pending-line .cm-gutterElement": {
    color: "var(--color-accent) !important",
  },
  "@keyframes cm-pending-pulse": {
    "0%,100%": { backgroundColor: "color-mix(in srgb, var(--color-accent) 22%, transparent)" },
    "50%": { backgroundColor: "color-mix(in srgb, var(--color-accent) 40%, transparent)" },
  },
});

// ── Search highlight (custom, replaces CM built-in search panel) ─────────────
const searchMatchEffect = StateEffect.define();
const searchMatchField = StateField.define({
  create: () => Decoration.none,
  update(decos, tr) {
    for (const e of tr.effects) if (e.is(searchMatchEffect)) return e.value;
    return decos.map(tr.changes);
  },
  provide: f => EditorView.decorations.from(f),
});
const SEARCH_THEME = EditorView.baseTheme({
  ".cm-smatch":     { backgroundColor: "color-mix(in srgb, var(--color-info) 18%, transparent)", borderRadius: "2px" },
  ".cm-smatch-cur": { backgroundColor: "color-mix(in srgb, var(--color-accent) 55%, transparent)", borderRadius: "2px", outline: "1px solid var(--color-accent)" },
});
const normalMatchMark  = Decoration.mark({ class: "cm-smatch" });
const currentMatchMark = Decoration.mark({ class: "cm-smatch-cur" });

// ── Function-call highlights ─────────────────────────────────────────────────
const FN_HIGHLIGHT_THEME = EditorView.theme({
  ".cm-fn-vugen, .cm-fn-vugen span": { color: `var(${VUGEN_FN_COLOR_VAR}) !important` },
  ".cm-fn-user, .cm-fn-user span":   { color: `${USER_FN_COLOR} !important` },
});

const vugenFnMark = Decoration.mark({ class: "cm-fn-vugen" });
const userFnMark  = Decoration.mark({ class: "cm-fn-user" });

const fnCallHighlighter = [FN_HIGHLIGHT_THEME, ViewPlugin.fromClass(
  class {
    constructor(view) { this.decorations = this.build(view); }
    update(update) {
      if (update.docChanged || update.viewportChanged) this.decorations = this.build(update.view);
    }
    build(view) {
      const builder = new RangeSetBuilder();
      const tree = syntaxTree(view.state);
      const text = view.state.doc.toString();
      const re = new RegExp(FN_CALL_RE);
      let m;
      while ((m = re.exec(text)) !== null) {
        const start = m.index;
        const node = tree.resolveInner(start, 1);
        if (node.type.name.toLowerCase().includes("comment") || node.type.name === "String") continue;
        const end = start + m[1].length;
        builder.add(start, end, /^(lr_|web_)/.test(m[1]) ? vugenFnMark : userFnMark);
      }
      return builder.finish();
    }
  },
  { decorations: (v) => v.decorations },
)];

// ── Highlight parameter {nama} ────────────────────────────────────────────────
const paramMark = Decoration.mark({ class: "cm-param-ref" });

/**
 * Sorot referensi parameter seperti {date}. Hanya nama yang ada di .prm/.dat yang disorot;
 * `{nama}` lain dibiarkan (bisa saja teks JSON biasa).
 * @param {string[]} paramNames
 */
function makeParamHighlighter(paramNames) {
  const known = new Set(paramNames);
  const matcher = new MatchDecorator({
    regexp: /\{(\w+)\}/g,
    decorate(add, from, to, match) {
      if (known.has(match[1])) add(from, to, paramMark);
      // Parameter tidak dikenal: tidak diberi dekorasi apapun
    },
  });
  return ViewPlugin.fromClass(
    class {
      constructor(view) { this.decorations = matcher.createDeco(view); }
      update(update) { this.decorations = matcher.updateDeco(update, this.decorations); }
    },
    { decorations: (v) => v.decorations },
  );
}

const PARAM_THEME = EditorView.baseTheme({
  ".cm-param-ref": {
    color: PARAM_COLOR,
    backgroundColor: "rgba(126,224,161,0.14)",
    borderRadius: "3px",
    boxShadow: "0 0 0 1px rgba(126,224,161,0.35)",
    fontWeight: "600",
  },
});

// ── Breakpoint gutter ─────────────────────────────────────────────────────────
class BpMarker extends GutterMarker {
  constructor(active = true) {
    super();
    this.active = active;
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = this.active ? "cm-bp-dot cm-bp-dot--on" : "cm-bp-dot cm-bp-dot--ghost";
    el.textContent = "●";
    el.title = this.active ? "Remove breakpoint" : "Add breakpoint";
    return el;
  }
  eq(other) { return other instanceof BpMarker && other.active === this.active; }
}
const bpMarker = new BpMarker(true);
const bpGhostMarker = new BpMarker(false);

const toggleBpEffect = StateEffect.define(); // number: 1-based line to toggle
const setBpEffect = StateEffect.define();    // number[]: replace entire set

const bpField = StateField.define({
  create: () => new Set(),
  update(lines, tr) {
    for (const e of tr.effects) {
      if (e.is(toggleBpEffect)) {
        const next = new Set(lines);
        if (next.has(e.value)) next.delete(e.value);
        else next.add(e.value);
        return next;
      }
      if (e.is(setBpEffect)) return new Set(e.value);
    }
    return lines;
  },
});

const BP_THEME = EditorView.baseTheme({
  ".cm-bp-gutter": { width: "18px", cursor: "pointer" },
  ".cm-bp-gutter .cm-gutterElement": {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "0",
    lineHeight: "1",
  },
  // Kolom breakpoint tidak terlihat sampai disorot: seluruh kolom memberi petunjuk samar,
  // baris di bawah kursor lebih jelas.
  ".cm-bp-gutter:hover .cm-bp-dot--ghost": { opacity: "0.18" },
  ".cm-bp-gutter .cm-gutterElement:hover .cm-bp-dot--ghost": { opacity: "0.6" },
  ".cm-bp-dot": {
    fontSize: "13px",
    lineHeight: "1",
    userSelect: "none",
  },
  ".cm-bp-dot--on": { color: "var(--color-danger)" },
  ".cm-bp-dot--ghost": { color: "var(--color-danger)", opacity: "0" },
});

const bpGutter = gutter({
  class: "cm-bp-gutter",
  markers(view) {
    const lines = view.state.field(bpField);
    if (lines.size === 0) return RangeSet.empty;
    const marks = [];
    for (const ln of lines) {
      if (ln >= 1 && ln <= view.state.doc.lines) {
        marks.push(bpMarker.range(view.state.doc.line(ln).from));
      }
    }
    return RangeSet.of(marks, true);
  },
  initialSpacer: () => bpGhostMarker,
  lineMarker(view, line) {
    const ln = view.state.doc.lineAt(line.from).number;
    const lines = view.state.field(bpField);
    return lines.has(ln) ? null : bpGhostMarker;
  },
  lineMarkerChange: (update) => update.transactions.some((tr) => tr.effects.some((e) => e.is(toggleBpEffect) || e.is(setBpEffect))),
  domEventHandlers: {
    mousedown(view, line) {
      if (view.state.readOnly) return true; // breakpoint dikunci selama run
      const ln = view.state.doc.lineAt(line.from).number;
      view.dispatch({ effects: toggleBpEffect.of(ln) });
      return true;
    },
  },
});

const THEME = EditorView.theme({
  "&": { height: "100%", fontSize: "12.5px", backgroundColor: "var(--color-page)" },
  ".cm-scroller": {
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
    lineHeight: "1.55",
  },
  ".cm-gutters": { backgroundColor: "var(--color-sunken)", border: "none" },
  // Search panel
  ".cm-panels-bottom": { backgroundColor: "var(--color-surface)", borderTop: "1px solid var(--color-line)" },
  ".cm-search": {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "6px 8px",
    padding: "8px 12px",
    fontSize: "12px",
  },
  ".cm-search br": { display: "none" },
  ".cm-search label": {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    color: "var(--color-fg-subtle)",
  },
  ".cm-search input[type=checkbox]": { accentColor: "var(--color-accent)" },
  ".cm-textfield": {
    height: "26px",
    width: "220px",
    backgroundColor: "var(--color-sunken)",
    border: "1px solid var(--color-line-strong)",
    borderRadius: "3px",
    color: "var(--color-fg)",
    padding: "0 6px",
    fontSize: "12px",
    outline: "none",
    boxSizing: "border-box",
  },
  ".cm-textfield:focus": { borderColor: "var(--color-accent)" },
  ".cm-button": {
    height: "26px",
    padding: "0 10px",
    backgroundColor: "var(--color-raised)",
    border: "1px solid var(--color-line-strong)",
    borderRadius: "3px",
    color: "var(--color-fg)",
    fontSize: "12px",
    backgroundImage: "none",
    cursor: "pointer",
  },
  ".cm-button:hover": { borderColor: "var(--color-line-hover)" },
  "button[name=close]": {
    marginLeft: "auto",
    width: "20px",
    height: "20px",
    padding: "0",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "transparent",
    border: "none",
    color: "var(--color-muted)",
    fontSize: "14px",
    cursor: "pointer",
    backgroundImage: "none",
  },
  "button[name=close]:hover": { color: "var(--color-fg)" },
  // Search match highlight
  ".cm-searchMatch": {
    backgroundColor: "color-mix(in srgb, var(--color-accent) 25%, transparent)",
    outline: "1px solid color-mix(in srgb, var(--color-accent) 50%, transparent)",
    borderRadius: "2px",
  },
  ".cm-searchMatch-selected": { backgroundColor: "color-mix(in srgb, var(--color-accent) 50%, transparent)" },
});

// ── Minimap ───────────────────────────────────────────────────────────────────
function _buildMinimap(containerEl, view) {
  const DPR = Math.min(window.devicePixelRatio || 1, 2);
  const W  = 100; // logical px width
  const LH = 2;   // logical px per line

  const CHAR_W = 0.6; // logical px per kolom
  // Warna sintaks diambil dari HighlightStyle One Dark yang sama dengan editor
  const syntaxColors = classColorMap(oneDarkHighlightStyle.module?.getRules() ?? "");
  /** @type {Set<string>} parameter yang dikenal (disorot hijau, seperti di editor) */
  let knownParams = new Set();

  const wrap = document.createElement('div');
  wrap.style.cssText = `width:${W}px;flex-shrink:0;position:relative;overflow:hidden;border-left:1px solid var(--color-line);`;

  const canvas = document.createElement('canvas');
  canvas.style.cssText = `position:absolute;left:0;top:0;width:${W}px;cursor:ns-resize;user-select:none;`;

  const vp = document.createElement('div');
  vp.style.cssText = `position:absolute;left:0;right:0;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.13);box-sizing:border-box;pointer-events:none;border-radius:1px;`;

  wrap.appendChild(canvas);
  wrap.appendChild(vp);
  containerEl.appendChild(wrap);

  let canvasH = 0;
  let _queued = false;

  /** Warna per karakter seluruh dokumen, mengikuti urutan pewarnaan editor */
  function charColors(state, text) {
    const colors = new Array(text.length);
    const tree = ensureSyntaxTree(state, state.doc.length, 50) ?? syntaxTree(state);
    highlightTree(tree, oneDarkHighlightStyle, (from, to, classes) => {
      const color = colorOfClasses(classes, syntaxColors);
      if (color) colors.fill(color, from, to);
    });

    const css = getComputedStyle(view.dom);
    const vugenColor = css.getPropertyValue(VUGEN_FN_COLOR_VAR).trim() || VUGEN_FN_COLOR_FALLBACK;
    const re = new RegExp(FN_CALL_RE);
    let m;
    while ((m = re.exec(text)) !== null) {
      const node = tree.resolveInner(m.index, 1);
      if (node.type.name.toLowerCase().includes("comment") || node.type.name === "String") continue;
      colors.fill(/^(lr_|web_)/.test(m[1]) ? vugenColor : USER_FN_COLOR, m.index, m.index + m[1].length);
    }
    if (knownParams.size > 0) {
      for (const p of text.matchAll(/\{(\w+)\}/g)) {
        if (knownParams.has(p[1])) colors.fill(PARAM_COLOR, p.index, p.index + p[0].length);
      }
    }
    return colors;
  }

  function doPaint() {
    const state = view.state;
    const doc = state.doc;
    const lines = doc.lines;
    canvasH = lines * LH;

    canvas.width  = W * DPR;
    canvas.height = canvasH * DPR;
    canvas.style.height = canvasH + 'px';

    const ctx = canvas.getContext('2d');
    ctx.scale(DPR, DPR);
    // Latar sama dengan latar editor (bukan warna tetap)
    const bg = getComputedStyle(view.dom).backgroundColor;
    ctx.fillStyle = bg && bg !== 'rgba(0, 0, 0, 0)' ? bg : '#282c34';
    wrap.style.background = ctx.fillStyle; // area di bawah baris terakhir ikut warna editor
    ctx.fillRect(0, 0, W, canvasH);

    const text = doc.toString();
    const colors = charColors(state, text);
    const tabSize = state.tabSize;
    const fallback = oneDarkPalette.ivory;
    for (let i = 1; i <= lines; i++) {
      const line = doc.line(i);
      if (!line.text.trim()) continue;
      const y = (i - 1) * LH;
      for (const run of colorRuns(line.text, colors.slice(line.from, line.to), fallback, tabSize)) {
        const x = 2 + run.col * CHAR_W;
        if (x >= W - 2) break;
        ctx.fillStyle = run.color;
        ctx.fillRect(x, y, Math.min(run.len * CHAR_W, W - 2 - x), 1.5);
      }
    }

    doViewport();
  }

  function doViewport() {
    const sd = view.scrollDOM;
    const wH = wrap.clientHeight;
    if (!wH || !canvasH) return;

    const scrollable  = Math.max(sd.scrollHeight - sd.clientHeight, 1);
    const scrollRatio = sd.scrollTop / scrollable;
    const viewRatio   = Math.min(sd.clientHeight / sd.scrollHeight, 1);

    const sliderTop = scrollRatio * canvasH;
    const sliderH   = Math.max(viewRatio * canvasH, 8);

    const center = sliderTop + sliderH / 2;
    const pan    = Math.max(0, Math.min(center - wH / 2, canvasH - wH));

    canvas.style.top = `-${pan}px`;
    vp.style.top     = `${sliderTop - pan}px`;
    vp.style.height  = `${sliderH}px`;
  }

  function scrollTo(clientY) {
    const rect = wrap.getBoundingClientRect();
    const pan  = parseFloat(canvas.style.top || '0');
    const y    = clientY - rect.top - pan;
    const pct  = Math.max(0, Math.min(y / canvasH, 1));
    const sd   = view.scrollDOM;
    sd.scrollTop = pct * Math.max(sd.scrollHeight - sd.clientHeight, 0);
  }

  let dragging = false;
  const _onMove = e => { if (dragging) scrollTo(e.clientY); };
  const _onUp   = () => { dragging = false; };
  wrap.addEventListener('mousedown', e => { dragging = true; scrollTo(e.clientY); e.preventDefault(); });
  window.addEventListener('mousemove', _onMove);
  window.addEventListener('mouseup',   _onUp);
  view.scrollDOM.addEventListener('scroll', doViewport, { passive: true });

  const ro = new ResizeObserver(doViewport);
  ro.observe(wrap);

  let _debounceTimer = 0;

  return {
    repaint() {
      clearTimeout(_debounceTimer);
      _debounceTimer = setTimeout(() => {
        if (_queued) return;
        _queued = true;
        requestAnimationFrame(() => { _queued = false; doPaint(); });
      }, 300);
    },
    updateViewport() {
      requestAnimationFrame(doViewport);
    },
    /** @param {string[]} names parameter yang disorot, sama dengan editor */
    setParams(names) {
      knownParams = new Set(names);
      this.repaint();
    },
    destroy() {
      view.scrollDOM.removeEventListener('scroll', doViewport);
      window.removeEventListener('mousemove', _onMove);
      window.removeEventListener('mouseup',   _onUp);
      ro.disconnect();
      wrap.remove();
    },
  };
}

/**
 * @param {HTMLElement} root
 * @param {{ onChange?: () => void }} [options]
 */
export function createEditor(root, { onChange, onBreakpointsChange } = {}) {
  root.replaceChildren();
  root.style.cssText = 'display:flex;flex-direction:row;height:100%;';
  const editorInner = document.createElement('div');
  editorInner.style.cssText = 'flex:1;min-width:0;min-height:0;overflow:hidden;height:100%;';
  root.appendChild(editorInner);

  let _minimap = null;

  const wrapCompartment = new Compartment();
  const idleCompartment = new Compartment();
  const completionsCompartment = new Compartment();
  const paramHighlightCompartment = new Compartment();
  const idleExtensions = [highlightActiveLine(), highlightSelectionMatches(), EditorState.readOnly.of(false)];
  const runningExtensions = [EditorState.readOnly.of(true)];

  /** Beautify current doc, preserve line+col cursor, restore scroll position. */
  function _applyBeautify(v) {
    const cur = v.state.doc.toString();
    const fmt = beautifyC(cur);
    if (fmt === cur) return;
    const { head } = v.state.selection.main;
    const srcLine = v.state.doc.lineAt(head);
    const col = head - srcLine.from;
    const fmtLines = fmt.split('\n');
    const tgtIdx = Math.min(srcLine.number, fmtLines.length) - 1;
    let newFrom = 0;
    for (let i = 0; i < tgtIdx; i++) newFrom += fmtLines[i].length + 1;
    const newHead = newFrom + Math.min(col, fmtLines[tgtIdx].length);
    const savedScroll = v.scrollDOM.scrollTop;
    v.dispatch({ changes: { from: 0, to: cur.length, insert: fmt }, selection: { anchor: newHead } });
    requestAnimationFrame(() => { v.scrollDOM.scrollTop = savedScroll; });
  }

  const state = EditorState.create({
    doc: "",
    extensions: [
      lineNumbers(),
      highlightActiveLineGutter(),
      idleCompartment.of(idleExtensions),
      drawSelection(),
      history(),
      bracketMatching(),
      indentOnInput(),
      cpp(),
      oneDark,
      THEME,
      EditorView.editable.of(true),
      wrapCompartment.of([]), // word wrap off by default
      completionsCompartment.of([]),
      paramHighlightCompartment.of(makeParamHighlighter([])),
      PARAM_THEME,
      fnCallHighlighter,
      pendingLineField,
      PENDING_THEME,
      searchMatchField,
      SEARCH_THEME,
      bpField,
      BP_THEME,
      bpGutter,
      keymap.of([
        ...defaultKeymap,
        ...historyKeymap,
        indentWithTab,
        { key: "Ctrl-f", run: (v) => { const sel = v.state.selection.main; const text = sel.empty ? undefined : v.state.doc.sliceString(sel.from, sel.to); _openSearchModal(text); return true; } },
        { key: "Ctrl-h", run: (v) => { const sel = v.state.selection.main; const text = sel.empty ? undefined : v.state.doc.sliceString(sel.from, sel.to); _openSearchModal(text, true); return true; } },
        { key: "F3",       run: () => { _navMatch(1);  return true; } },
        { key: "Shift-F3", run: () => { _navMatch(-1); return true; } },
        { key: "Escape",   run: () => { if (!_modalEl?.hidden) { _closeSearchModal(); return true; } return false; } },
        { key: "Shift-Alt-f", run: (view) => { if (!view.state.readOnly) { _applyBeautify(view); } return true; } },
      ]),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) { onChange?.(); _minimap?.repaint(); }
        if (update.viewportChanged) _minimap?.updateViewport();
        if (update.transactions.some((tr) => tr.effects.some((e) => e.is(toggleBpEffect) || e.is(setBpEffect)))) {
          onBreakpointsChange?.(new Set(update.state.field(bpField)));
        }
      }),
    ],
  });

  const view = new EditorView({ state, parent: editorInner });
  _minimap = _buildMinimap(root, view);

  // ── Search state ────────────────────────────────────────────────────────────
  let _smMatches = []; // {from,to,line,lineText,colStart,colEnd}
  let _smIdx = 0;
  let _smFindAllCb = null;

  function _buildMatches(text, caseSensitive, useRegexp) {
    if (!text) return [];
    const src = view.state.doc.toString();
    let re;
    try {
      const esc = useRegexp ? text : text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      re = new RegExp(esc, caseSensitive ? 'g' : 'gi');
    } catch { return []; }
    const doc = view.state.doc;
    const result = [];
    let m;
    while ((m = re.exec(src)) !== null) {
      const line = doc.lineAt(m.index);
      result.push({ from: m.index, to: m.index + m[0].length, line: line.number, lineText: line.text, colStart: m.index - line.from, colEnd: m.index - line.from + m[0].length });
      if (m[0].length === 0) re.lastIndex++;
    }
    return result;
  }

  function _buildMatchesInRange(text, caseSensitive, useRegexp, fromOff, toOff) {
    if (!text) return [];
    const src = view.state.doc.sliceString(fromOff, toOff);
    let re;
    try {
      const esc = useRegexp ? text : text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      re = new RegExp(esc, caseSensitive ? 'g' : 'gi');
    } catch { return []; }
    const doc = view.state.doc;
    const result = [];
    let m;
    while ((m = re.exec(src)) !== null) {
      const absFrom = m.index + fromOff;
      const line = doc.lineAt(absFrom);
      result.push({ from: absFrom, to: absFrom + m[0].length, line: line.number, lineText: line.text, colStart: absFrom - line.from, colEnd: absFrom - line.from + m[0].length });
      if (m[0].length === 0) re.lastIndex++;
    }
    return result;
  }

  function _applyHighlights(matches, idx) {
    if (!matches.length) { view.dispatch({ effects: searchMatchEffect.of(Decoration.none) }); return; }
    const builder = new RangeSetBuilder();
    matches.forEach((m, i) => builder.add(m.from, m.to, i === idx ? currentMatchMark : normalMatchMark));
    view.dispatch({ effects: searchMatchEffect.of(builder.finish()) });
  }

  function _navMatch(delta) {
    if (!_smMatches.length) return;
    _smIdx = ((_smIdx + delta) % _smMatches.length + _smMatches.length) % _smMatches.length;
    const m = _smMatches[_smIdx];
    view.dispatch({ selection: { anchor: m.from, head: m.to }, effects: EditorView.scrollIntoView(m.from, { y: 'center' }) });
    _applyHighlights(_smMatches, _smIdx);
    _smCountEl && (_smCountEl.textContent = `${_smIdx + 1}/${_smMatches.length}`);
  }

  // ── Search modal DOM ────────────────────────────────────────────────────────
  const _modalStyle = document.createElement('style');
  _modalStyle.textContent = `
    #_cmSM{position:fixed;z-index:200;background:var(--color-hover);border:1px solid var(--color-line-strong);border-radius:6px;
      box-shadow:0 4px 20px rgba(0,0,0,.55);font-family:ui-monospace,monospace;font-size:12px;color:var(--color-fg-subtle);min-width:340px}
    #_cmSM .sm-row{display:flex;align-items:center;gap:3px;padding:5px 7px}
    #_cmSM .sm-rrow{padding-top:2px;padding-bottom:6px;border-top:1px solid var(--color-line)}
    #_cmSM .sm-in{flex:1;min-width:0;background:var(--color-page);border:1px solid var(--color-line-strong);border-radius:3px;
      color:var(--color-fg-subtle);font-size:12px;padding:3px 7px;outline:none}
    #_cmSM .sm-in:focus{border-color:var(--color-info)}
    #_cmSM .sm-opt,#_cmSM .sm-nav{background:none;border:1px solid transparent;border-radius:3px;
      color:var(--color-muted);cursor:pointer;font-size:11px;padding:2px 5px;line-height:1.3}
    #_cmSM .sm-opt:hover,#_cmSM .sm-nav:hover{background:var(--color-line-strong);color:var(--color-fg-subtle)}
    #_cmSM .sm-opt.on{border-color:#61afef55;background:#61afef22;color:var(--color-info)}
    #_cmSM .sm-sep{width:1px;height:14px;background:var(--color-line-strong);margin:0 3px;flex-shrink:0}
    #_cmSM .sm-cnt{color:var(--color-dim);font-size:11px;min-width:38px;text-align:center;white-space:nowrap}
    #_cmSM .sm-btn{background:var(--color-raised);border:1px solid var(--color-line-strong);border-radius:3px;
      color:var(--color-fg-soft);cursor:pointer;font-size:11px;padding:2px 8px;white-space:nowrap;line-height:1.5}
    #_cmSM .sm-btn:hover{border-color:var(--color-line-hover);color:var(--color-fg)}
    #_cmSM .sm-tog{background:none;border:1px solid transparent;border-radius:3px;
      color:var(--color-muted);cursor:pointer;font-size:9px;padding:2px 4px;line-height:1.3;flex-shrink:0}
    #_cmSM .sm-tog:hover{background:var(--color-line-strong);color:var(--color-fg-subtle)}
    #_cmSM .sm-tog.on{color:var(--color-info)}
    #_cmSM .sm-x{background:none;border:none;color:var(--color-dim);cursor:pointer;font-size:16px;padding:0 3px;line-height:1}
    #_cmSM .sm-x:hover{color:var(--color-fg-subtle)}
    #_cmSM .sm-spc{width:17px;flex-shrink:0}
    #_cmSM .sm-srow{padding:3px 7px 5px;border-top:1px solid var(--color-line);display:flex;align-items:center;gap:3px}
    #_cmSM .sm-sco{background:none;border:1px solid transparent;border-radius:3px;color:var(--color-muted);cursor:pointer;font-size:10px;padding:2px 6px;line-height:1.4}
    #_cmSM .sm-sco:hover{background:var(--color-line-strong);color:var(--color-fg-subtle)}
    #_cmSM .sm-sco.on{border-color:#61afef55;background:#61afef22;color:var(--color-info)}
  `;
  document.head.appendChild(_modalStyle);

  const _modalEl = document.createElement('div');
  _modalEl.id = '_cmSM';
  _modalEl.hidden = true;
  _modalEl.innerHTML = `
  <div class="sm-row">
    <button class="sm-tog" data-role="tog" title="Toggle Replace (Ctrl+H)">▶</button>
    <input class="sm-in" type="text" placeholder="Search…" autocomplete="off" spellcheck="false">
    <button class="sm-opt" data-role="case" title="Match Case">Aa</button>
    <button class="sm-opt" data-role="re"   title="Use RegExp">.*</button>
    <span class="sm-sep"></span>
    <button class="sm-nav" data-role="prev" title="Previous (Shift+Enter)">↑</button>
    <button class="sm-nav" data-role="next" title="Next (Enter)">↓</button>
    <span class="sm-cnt">—</span>
    <button class="sm-btn" data-role="all"  title="Find All → Search panel (Ctrl+Enter)">Find All</button>
    <button class="sm-x"   data-role="close" title="Close (Esc)">×</button>
  </div>
  <div class="sm-srow">
    <span style="font-size:10px;color:var(--color-dim);flex-shrink:0">in:</span>
    <button class="sm-sco on" data-sm-scope="file"      title="Search in current file">File</button>
    <button class="sm-sco"    data-sm-scope="selection" title="Search in selection">Selection</button>
    <button class="sm-sco"    data-sm-scope="project"   title="Search all project files">Project</button>
  </div>
  <div class="sm-row sm-rrow" hidden>
    <span class="sm-spc"></span>
    <input class="sm-in" data-role="rep" type="text" placeholder="Replace…" autocomplete="off" spellcheck="false">
    <button class="sm-btn" data-role="rep-one" title="Replace current (Enter)">Replace</button>
    <button class="sm-btn" data-role="rep-all" title="Replace All">All</button>
  </div>`;
  document.body.appendChild(_modalEl);

  const _smInput   = _modalEl.querySelector('.sm-row:first-child .sm-in');
  const _smCaseBtn = _modalEl.querySelector('[data-role="case"]');
  const _smReBtn   = _modalEl.querySelector('[data-role="re"]');
  const _smCountEl = _modalEl.querySelector('.sm-cnt');
  const _smTog     = _modalEl.querySelector('[data-role="tog"]');
  const _smRrow    = _modalEl.querySelector('.sm-rrow');
  const _smRepInput = _modalEl.querySelector('[data-role="rep"]');
  const _smScopeBtns = _modalEl.querySelectorAll('[data-sm-scope]');
  function _getScope() { return _modalEl.querySelector('[data-sm-scope].on')?.dataset.smScope ?? 'file'; }
  _smScopeBtns.forEach(btn => btn.addEventListener('click', () => {
    _smScopeBtns.forEach(b => b.classList.remove('on'));
    btn.classList.add('on');
    _runSearch();
  }));

  function _smCaseOn() { return _smCaseBtn.classList.contains('on'); }
  function _smReOn()   { return _smReBtn.classList.contains('on'); }

  function _runSearch() {
    const text = _smInput.value;
    const scope = _getScope();

    if (scope === 'project') {
      _smMatches = [];
      _smIdx = 0;
      _smCountEl.textContent = text ? 'All files' : '—';
      _smInput.style.borderColor = '';
      view.dispatch({ effects: searchMatchEffect.of(Decoration.none) });
      return;
    }

    if (scope === 'selection') {
      const sel = view.state.selection.main;
      _smMatches = text
        ? (sel.empty ? _buildMatches(text, _smCaseOn(), _smReOn()) : _buildMatchesInRange(text, _smCaseOn(), _smReOn(), sel.from, sel.to))
        : [];
    } else {
      _smMatches = text ? _buildMatches(text, _smCaseOn(), _smReOn()) : [];
    }

    _smIdx = 0;
    if (!text) {
      _smCountEl.textContent = '—';
      _smInput.style.borderColor = '';
      view.dispatch({ effects: searchMatchEffect.of(Decoration.none) });
    } else if (_smMatches.length) {
      _smCountEl.textContent = `1/${_smMatches.length}`;
      _smInput.style.borderColor = '';
      _applyHighlights(_smMatches, 0);
    } else {
      _smCountEl.textContent = 'Not found';
      _smInput.style.borderColor = 'var(--color-danger)';
      view.dispatch({ effects: searchMatchEffect.of(Decoration.none) });
    }
  }

  function _toggleReplace(show) {
    const on = show ?? _smRrow.hidden;
    _smRrow.hidden = !on;
    _smTog.classList.toggle('on', on);
    _smTog.textContent = on ? '▼' : '▶';
    if (on) _smRepInput.focus();
  }

  function _doReplace() {
    if (view.state.readOnly || !_smMatches.length || _getScope() === 'project') return;
    const m = _smMatches[_smIdx];
    const repText = _smRepInput.value;
    view.dispatch({ changes: { from: m.from, to: m.to, insert: repText } });
    _runSearch();
    _smCountEl.textContent = _smMatches.length ? `${Math.min(_smIdx + 1, _smMatches.length)}/${_smMatches.length}` : '—';
  }

  function _doReplaceAll() {
    if (view.state.readOnly || !_smMatches.length || _getScope() === 'project') return;
    const repText = _smRepInput.value;
    // build changes in reverse order to preserve offsets
    const changes = _smMatches.slice().reverse().map(m => ({ from: m.from, to: m.to, insert: repText }));
    view.dispatch({ changes });
    _runSearch();
    _smCountEl.textContent = '—';
  }

  function _openSearchModal(initialText, withReplace = false) {
    const rect = root.getBoundingClientRect();
    _modalEl.style.top   = (rect.top + 6) + 'px';
    _modalEl.style.right = (window.innerWidth - rect.right + 8) + 'px';
    _modalEl.hidden = false;
    if (withReplace && _smRrow.hidden) _toggleReplace(true);
    if (initialText !== undefined) _smInput.value = initialText;
    _smInput.focus(); _smInput.select();
    _runSearch();
  }

  function _closeSearchModal() {
    _modalEl.hidden = true;
    _smMatches = [];
    _smInput.style.borderColor = '';
    _smCountEl.textContent = '—';
    view.dispatch({ effects: searchMatchEffect.of(Decoration.none) });
    view.focus();
  }

  _smInput.addEventListener('input', _runSearch);
  _smInput.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); _runSearch(); _smFindAllCb?.(_smMatches.slice(), _smInput.value, { scope: _getScope(), caseSensitive: _smCaseOn(), useRegexp: _smReOn() }); return; }
    if (e.key === 'Enter') { e.preventDefault(); _navMatch(e.shiftKey ? -1 : 1); }
    if (e.key === 'Escape') { e.preventDefault(); _closeSearchModal(); }
  });
  _smRepInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); _doReplace(); }
    if (e.key === 'Escape') { e.preventDefault(); _closeSearchModal(); }
  });
  _smCaseBtn.addEventListener('click', () => { _smCaseBtn.classList.toggle('on'); _runSearch(); });
  _smReBtn.addEventListener('click',   () => { _smReBtn.classList.toggle('on');   _runSearch(); });
  _smTog.addEventListener('click',     () => _toggleReplace());
  _modalEl.querySelector('[data-role="prev"]').addEventListener('click',    () => _navMatch(-1));
  _modalEl.querySelector('[data-role="next"]').addEventListener('click',    () => _navMatch(1));
  _modalEl.querySelector('[data-role="all"]').addEventListener('click',     () => { _runSearch(); _smFindAllCb?.(_smMatches.slice(), _smInput.value, { scope: _getScope(), caseSensitive: _smCaseOn(), useRegexp: _smReOn() }); });
  _modalEl.querySelector('[data-role="rep-one"]').addEventListener('click', () => _doReplace());
  _modalEl.querySelector('[data-role="rep-all"]').addEventListener('click', () => _doReplaceAll());
  _modalEl.querySelector('[data-role="close"]').addEventListener('click',   () => _closeSearchModal());

  window.addEventListener('resize', () => { if (!_modalEl.hidden) { const r = root.getBoundingClientRect(); _modalEl.style.top = (r.top+6)+'px'; _modalEl.style.right=(window.innerWidth-r.right+8)+'px'; } });

  return {
    /**
     * @param {number} line nomor baris 1-based
     */
    focusLine(line) {
      const total = view.state.doc.lines;
      const target = Math.min(Math.max(Math.trunc(Number(line)) || 1, 1), total);
      const info = view.state.doc.line(target);
      view.dispatch({
        selection: { anchor: info.from, head: info.to },
        scrollIntoView: true,
      });
      view.focus();
    },

    /** @param {string} text */
    setDoc(text) {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: text },
      });
      if (!_modalEl.hidden) _runSearch();
    },

    getViewState() {
      return { anchor: view.state.selection.main.anchor, scrollTop: view.scrollDOM.scrollTop };
    },

    restoreViewState({ anchor = 0, scrollTop = 0 } = {}) {
      const safe = Math.min(anchor, view.state.doc.length);
      view.dispatch({ selection: { anchor: safe } });
      requestAnimationFrame(() => { view.scrollDOM.scrollTop = scrollTop; });
    },

    getValue() {
      return view.state.doc.toString();
    },

    focus() {
      view.focus();
    },

    /**
     * Pasang listener ke editor.
     * @param {"cursorActivity"} event dipanggil saat seleksi/kursor berubah
     * @param {Function} handler
     */
    on(event, handler) {
      if (event !== "cursorActivity") return;
      view.dispatch({
        effects: StateEffect.appendConfig.of(
          EditorView.updateListener.of((update) => {
            if (update.selectionSet) handler(update);
          }),
        ),
      });
    },

    /** Posisi kursor: { line } 0-based */
    getCursor() {
      return { line: view.state.doc.lineAt(view.state.selection.main.head).number - 1 };
    },

    /**
     * Highlight the given 1-based line as "pending" (pulsing amber).
     * Pass null or 0 to clear the highlight.
     * @param {number|null} lineNum
     */
    highlightPendingLine(lineNum) {
      const num = (lineNum && lineNum >= 1) ? lineNum : null;
      view.dispatch({ effects: setPendingLine.of(num) });
      if (num && num <= view.state.doc.lines) {
        const pos = view.state.doc.line(num).from;
        // Scroll hanya bila baris di luar area terlihat, supaya tidak melompat di tiap baris
        const coords = view.coordsAtPos(pos);
        const rect = view.scrollDOM.getBoundingClientRect();
        const visible = coords && coords.top >= rect.top + 40 && coords.bottom <= rect.bottom - 40;
        if (!visible) view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: "center" }) });
      }
    },

    /**
     * Selama run: read-only, tanpa highlight teks yang mirip / active line, dan seleksi dikecilkan
     * ke kursor supaya satu-satunya sorotan adalah baris yang sedang berjalan.
     * @param {boolean} running
     */
    setRunning(running) {
      if (view.state.readOnly === running) return;
      view.dispatch({
        effects: idleCompartment.reconfigure(running ? runningExtensions : idleExtensions),
        selection: running ? { anchor: view.state.selection.main.head } : undefined,
      });
    },

    /** Toggle soft word wrap on/off */
    setWordWrap(enabled) {
      view.dispatch({
        effects: wrapCompartment.reconfigure(enabled ? EditorView.lineWrapping : []),
      });
    },

    /**
     * Update sumber autocomplete.
     * @param {string[]} paramNames - nama parameter dari .prm/.dat
     * @param {string[]} varNames   - variabel lokal + nama lr_save_string
     */
    setCompletions(paramNames = [], varNames = []) {
      view.dispatch({
        effects: [
          completionsCompartment.reconfigure(makeCompletionExtension(paramNames, varNames)),
          paramHighlightCompartment.reconfigure(makeParamHighlighter(paramNames)),
        ],
      });
      _minimap?.setParams(paramNames);
    },

    /**
     * Ganti seluruh isi file aktif (mis. hasil panel Tools) sebagai satu langkah yang bisa di-undo.
     * @param {string} text
     * @returns {boolean} false bila editor read-only (run sedang berjalan)
     */
    replaceContent(text) {
      if (view.state.readOnly) return false;
      const savedScroll = view.scrollDOM.scrollTop;
      const anchor = Math.min(view.state.selection.main.head, text.length);
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, selection: { anchor } });
      requestAnimationFrame(() => { view.scrollDOM.scrollTop = savedScroll; });
      return true;
    },

    /** Beautify (reindent) the document content in-place */
    beautify() {
      if (view.state.readOnly) return;
      _applyBeautify(view);
    },

    /** Set breakpoints for the current doc (replaces all). @param {Set<number>|number[]} lines */
    setBreakpoints(lines) {
      const arr = lines instanceof Set ? [...lines] : (Array.isArray(lines) ? lines : []);
      view.dispatch({ effects: setBpEffect.of(arr) });
    },

    /** @returns {Set<number>} current breakpoints (1-based line numbers) */
    getBreakpoints() {
      return new Set(view.state.field(bpField));
    },

    /** Open the floating search modal, optionally pre-filling query text. */
    openSearch(text) {
      _openSearchModal(text);
    },

    /**
     * Run a search and return matches. Does NOT open the modal.
     * @param {string} text
     * @param {{ caseSensitive?: boolean, useRegexp?: boolean }} [opts]
     * @returns {{ from: number, to: number, line: number, lineText: string, colStart: number, colEnd: number }[]}
     */
    findAll(text, opts = {}) {
      if (opts.scope === 'selection') {
        const sel = view.state.selection.main;
        if (!sel.empty) return _buildMatchesInRange(text, opts.caseSensitive ?? false, opts.useRegexp ?? false, sel.from, sel.to);
      }
      return _buildMatches(text, opts.caseSensitive ?? false, opts.useRegexp ?? false);
    },

    /**
     * Scroll to and select a range in the document.
     * @param {number} from
     * @param {number} to
     */
    goToPosition(from, to) {
      view.dispatch({
        selection: { anchor: from, head: to },
        effects: EditorView.scrollIntoView(from, { y: "center" }),
      });
      view.focus();
    },

    /**
     * Register a callback invoked when the user clicks "All" in the search modal.
     * @param {(matches: object[], query: string) => void} cb
     */
    setFindAllHandler(cb) {
      _smFindAllCb = cb;
    },

    destroy() {
      _modalEl.remove();
      _modalStyle.remove();
      view.destroy();
    },
  };
}
