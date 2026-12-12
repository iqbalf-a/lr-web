/**
 * src/vugen/utils/minimap.js — Bantuan murni untuk minimap editor.
 *
 * Minimap mewarnai per token dengan warna yang sama dengan editor: warna setiap karakter
 * diisi dulu (sintaks One Dark, lalu fungsi VuGen/user dan parameter seperti dekorasi editor),
 * kemudian tiap baris dipecah menjadi potongan berwarna sama tanpa spasi.
 */

/**
 * Peta nama kelas → warna dari aturan CSS sebuah HighlightStyle (mis. ".ͼp {color: #c678dd;}").
 * @param {string} cssRules hasil `highlightStyle.module.getRules()`
 * @returns {Map<string, string>}
 */
export function classColorMap(cssRules) {
  const map = new Map();
  for (const match of String(cssRules ?? "").matchAll(/\.([^\s{,.]+)\s*\{([^}]*)\}/g)) {
    const color = /(?:^|;|\s)color:\s*([^;]+)/.exec(match[2]);
    if (color) map.set(match[1], color[1].trim());
  }
  return map;
}

/**
 * Warna untuk daftar kelas dari highlightTree: kelas terakhir yang punya warna menang.
 * @param {string} classes dipisah spasi
 * @param {Map<string, string>} map
 * @returns {string|null}
 */
export function colorOfClasses(classes, map) {
  let found = null;
  for (const name of classes.split(" ")) if (map.has(name)) found = map.get(name);
  return found;
}

/**
 * Potongan berwarna dalam satu baris, dengan kolom visual (tab = `tabSize` kolom).
 * Spasi/tab tidak digambar.
 *
 * @param {string} text isi baris
 * @param {(string|null|undefined)[]} colors warna per karakter (indeks sama dengan `text`)
 * @param {string} fallback warna teks biasa
 * @param {number} [tabSize]
 * @returns {{ col: number, len: number, color: string }[]}
 */
export function colorRuns(text, colors, fallback, tabSize = 4) {
  const runs = [];
  let col = 0;
  /** @type {{ col: number, len: number, color: string } | null} */
  let run = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === " " || ch === "\t") {
      run = null;
      col = ch === "\t" ? (Math.floor(col / tabSize) + 1) * tabSize : col + 1;
      continue;
    }
    const color = colors[i] || fallback;
    if (run && run.color === color) run.len++;
    else {
      run = { col, len: 1, color };
      runs.push(run);
    }
    col++;
  }
  return runs;
}
