/**
 * Wrapper: lr-raw-tx-indexer — number transactions without changing web requests.
 * @param {string} input
 * @param {{ startStep?: number, bpNum?: string }} options
 * @returns {{ output: string, log: string[] }}
 */
export function run(input, options = {}) {
  const startStep = options.startStep ?? 1;
  const bpNum = options.bpNum || "";

  function buildTxRenameMap(content) {
    const map = new Map();
    const entries = [];
    const reA = /^(?!\s*\/\/).*?lr_start_transaction\s*\(\s*"([^"]+)"\s*\)/gm;
    const reB = /^(?!\s*\/\/).*?lr_save_string\s*\(\s*"([^"]+)"\s*,/gm;
    let m;
    while ((m = reA.exec(content)) !== null) entries.push({ idx: m.index, name: m[1] });
    while ((m = reB.exec(content)) !== null) entries.push({ idx: m.index, name: m[1] });
    entries.sort((a, b) => a.idx - b.idx);

    let step = startStep;
    for (const { name } of entries) {
      if (map.has(name)) continue;
      const prefix = bpNum || "TX";
      const sem = name.match(/^BP\d+_\d+_(.+)/i)?.[1]
               ?? name.match(/^BP\d+_(.+)/i)?.[1]
               ?? name;
      map.set(name, `${prefix}_${String(step).padStart(2, "0")}_${sem}`);
      step++;
    }
    return map;
  }

  function processContent(content) {
    const txMap = buildTxRenameMap(content);
    if (!txMap.size) return { content, txRenamed: 0 };

    const lines = content.split(/(?<=\n)/);
    let currentTxOld = null;
    let currentTxNew = null;
    let txRenamed = 0;
    const result = [];

    for (let idx = 0; idx < lines.length; idx++) {
      let line = lines[idx];
      if (line.trimStart().startsWith("//")) { result.push(line); continue; }

      { const re = /(lr_start_transaction\s*\(\s*")([^"]+)(")/;
        const m = line.match(re);
        if (m) {
          const oldName = m[2]; const newName = txMap.get(oldName) ?? oldName;
          currentTxOld = oldName; currentTxNew = newName;
          if (oldName !== newName) txRenamed++;
          result.push(line.replace(re, `$1${newName}$3`)); continue;
        }
      }
      { const re = /(lr_save_string\s*\(\s*")([^"]+)(")/;
        const m = line.match(re);
        if (m && txMap.has(m[2])) {
          const oldName = m[2]; const newName = txMap.get(oldName);
          currentTxOld = oldName; currentTxNew = newName;
          if (oldName !== newName) txRenamed++;
          result.push(line.replace(re, `$1${newName}$3`)); continue;
        }
      }
      { const re = /(lr_end_transaction\s*\(\s*")([^"]+)(")/;
        const m = line.match(re);
        if (m) {
          const newName = currentTxNew ?? txMap.get(m[2]) ?? m[2];
          result.push(line.replace(re, `$1${newName}$3`));
          currentTxOld = currentTxNew = null; continue;
        }
      }
      { const re = /(lr_get_transaction_status\s*\(\s*")([^"]+)(")/;
        const m = line.match(re);
        if (m) {
          const newName = currentTxNew ?? txMap.get(m[2]) ?? m[2];
          result.push(line.replace(re, `$1${newName}$3`)); continue;
        }
      }
      if (currentTxOld && currentTxNew) {
        const escaped = currentTxOld.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const replaced = line.replace(new RegExp(`\\b${escaped}\\b`, "g"), currentTxNew);
        if (replaced !== line) { result.push(replaced); continue; }
      }
      result.push(line);
    }
    return { content: result.join(""), txRenamed };
  }

  const { content: output, txRenamed } = processContent(input);
  const log = txRenamed > 0
    ? [`Transaksi: ${txRenamed} di-rename`]
    : ["Tidak ada perubahan — file sudah dalam format yang benar."];
  return { output, log };
}
