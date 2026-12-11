/**
 * Wrapper: lr-raw-indexer — normalize transactions + rename RPS_* web requests.
 * @param {string} input
 * @param {{ startStep?: number, bpOverride?: string }} options
 * @returns {{ output: string, log: string[] }}
 */
export function run(input, options = {}) {
  const startStep = options.startStep ?? 1;

  const WEB_REQUEST_FUNCS = new Set([
    "web_custom_request", "web_url", "web_submit_data", "web_submit_form",
  ]);

  function detectBpNum(content) {
    let m = content.match(/lr_start_transaction\s*\(\s*"(BP\d+)/i);
    if (m) return m[1].toUpperCase();
    m = content.match(/lr_save_string\s*\(\s*"(BP\d+)/i);
    if (m) return m[1].toUpperCase();
    m = content.match(/Login\s*\(\s*"(BP\d+)/i);
    if (m) return m[1].toUpperCase();
    m = content.match(/Logout\s*\(\s*"(BP\d+)/i);
    if (m) return m[1].toUpperCase();
    m = content.match(/\b(BP\d+)\s*\(\s*\)/i);
    if (m) return m[1].toUpperCase();
    return null;
  }

  function extractEndpoint(url) {
    let p = url.replace(/^https?:\/\/[^/]*/, "").split("?")[0];
    const segments = p.split("/").filter((s) => s && !(s.startsWith("{") && s.endsWith("}")));
    if (!segments.length) return "unknown";
    const raw = segments[segments.length - 1];
    let clean = raw.replace(/[^a-zA-Z0-9]/g, "_").toLowerCase();
    clean = clean.replace(/_+/g, "_").replace(/^_|_$/g, "");
    return clean || "unknown";
  }

  function findUrlEndpoint(lines, startIdx) {
    for (let i = startIdx + 1; i < Math.min(startIdx + 30, lines.length); i++) {
      let m = lines[i].match(/"URL=([^"]+)"/);
      if (m) return extractEndpoint(m[1]);
      m = lines[i].match(/"Action=([^"]+)"/);
      if (m) return extractEndpoint(m[1]);
      if (/\bLAST\b/.test(lines[i]) && lines[i].includes(")")) break;
    }
    return "unknown";
  }

  function buildTxRenameMap(content, bpNum) {
    const map = new Map();
    const entries = [];
    const reA = /^(?!\s*\/\/).*?lr_start_transaction\s*\(\s*"(BP[^"]+)"\s*\)/gm;
    const reB = /^(?!\s*\/\/).*?lr_save_string\s*\(\s*"(BP[^"]+)"\s*,/gm;
    const reC = /^(?!\s*\/\/).*?Login\s*\(\s*"?(BP[^")\s]+)"?\s*\)/gm;
    const reD = /^(?!\s*\/\/).*?Logout\s*\(\s*"?(BP[^")\s]+)"?\s*\)/gm;
    let m;
    while ((m = reA.exec(content)) !== null) entries.push({ idx: m.index, name: m[1] });
    while ((m = reB.exec(content)) !== null) entries.push({ idx: m.index, name: m[1] });
    while ((m = reC.exec(content)) !== null) entries.push({ idx: m.index, name: m[1] });
    while ((m = reD.exec(content)) !== null) entries.push({ idx: m.index, name: m[1] });
    entries.sort((a, b) => a.idx - b.idx);

    let step = startStep;
    for (const { name } of entries) {
      if (map.has(name)) continue;
      let sem;
      let sm = name.match(/^BP\d+_\d+_(.+)/i);
      if (sm) { sem = sm[1]; }
      else { sm = name.match(/^BP\d+_(.+)/i); sem = sm ? sm[1] : name; }
      map.set(name, `${bpNum}_${String(step).padStart(2, "0")}_${sem}`);
      step++;
    }
    return map;
  }

  function processContent(content, bpNum) {
    const txMap = buildTxRenameMap(content, bpNum);
    if (!txMap.size) return { content, txRenamed: 0, webRenamed: 0 };

    const lines = content.split(/(?<=\n)/);
    let currentTxOld = null, currentTxNew = null, stepNumStr = null;
    let webCounter = 0, txRenamed = 0, webRenamed = 0;
    const result = [];

    for (let idx = 0; idx < lines.length; idx++) {
      let line = lines[idx];
      if (line.trimStart().startsWith("//")) { result.push(line); continue; }

      { const re = /(lr_start_transaction\s*\(\s*")([^"]+)(")/;
        const m = line.match(re);
        if (m) {
          const oldName = m[2]; const newName = txMap.get(oldName) ?? oldName;
          currentTxOld = oldName; currentTxNew = newName;
          const sn = newName.match(/_(\d+)_/); stepNumStr = sn ? sn[1].padStart(2, "0") : "00";
          webCounter = 0;
          if (oldName !== newName) txRenamed++;
          result.push(line.replace(re, `$1${newName}$3`)); continue;
        }
      }
      { const re = /(lr_save_string\s*\(\s*")([^"]+)(")/;
        const m = line.match(re);
        if (m && /^BP\d+/i.test(m[2])) {
          const oldName = m[2]; const newName = txMap.get(oldName) ?? oldName;
          currentTxOld = oldName; currentTxNew = newName;
          const sn = newName.match(/_(\d+)_/); stepNumStr = sn ? sn[1].padStart(2, "0") : "00";
          webCounter = 0;
          if (oldName !== newName) txRenamed++;
          result.push(line.replace(re, `$1${newName}$3`)); continue;
        }
      }
      { const reQ = /((?:Login|Logout)\s*\(\s*")([^"]+)(")/;
        const reUQ = /((?:Login|Logout)\s*\()(BP[^)\s]+)(\s*\))/;
        let m = line.match(reQ); let re = reQ;
        if (!m) { m = line.match(reUQ); re = reUQ; }
        if (m && /^BP\d+/i.test(m[2])) {
          const oldName = m[2]; const newName = txMap.get(oldName) ?? oldName;
          currentTxOld = oldName; currentTxNew = newName;
          const sn = newName.match(/_(\d+)_/); stepNumStr = sn ? sn[1].padStart(2, "0") : "00";
          webCounter = 0;
          if (oldName !== newName) txRenamed++;
          result.push(line.replace(re, `$1${newName}$3`)); continue;
        }
      }
      { const re = /(lr_end_transaction\s*\(\s*")([^"]+)(")/;
        const m = line.match(re);
        if (m) {
          const oldName = m[2];
          if (/^BP\d+/i.test(oldName)) {
            const newName = currentTxNew ?? txMap.get(oldName) ?? oldName;
            result.push(line.replace(re, `$1${newName}$3`));
          } else { result.push(line); }
          currentTxOld = currentTxNew = stepNumStr = null; continue;
        }
      }
      { const re = /(lr_get_transaction_status\s*\(\s*")([^"]+)(")/;
        const m = line.match(re);
        if (m) {
          const oldName = m[2];
          if (/^BP\d+/i.test(oldName)) {
            const newName = currentTxNew ?? txMap.get(oldName) ?? oldName;
            result.push(line.replace(re, `$1${newName}$3`));
          } else { result.push(line); }
          continue;
        }
      }
      if (currentTxNew) {
        const semNew = (currentTxNew.match(/^BP\d+_\d+_(.+)/i) || [])[1];
        const txNameRe = /\b(BP\d+_(?:\d+_)?[A-Za-z][A-Za-z0-9_]*)\b/g;
        const replaced = line.replace(txNameRe, (match) => {
          if (txMap.has(match)) return txMap.get(match);
          const semMatch = (match.match(/^BP\d+_\d+_(.+)/i) || [])[1];
          return semNew && semMatch === semNew ? currentTxNew : match;
        });
        if (replaced !== line) { result.push(replaced); continue; }
      }
      if (currentTxNew && stepNumStr) {
        let handled = false;
        for (const func of WEB_REQUEST_FUNCS) {
          const re = new RegExp(`(${func.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\(\\s*")([^"]+)(")`);
          const m = line.match(re);
          if (m) {
            webCounter++;
            const endpoint = findUrlEndpoint(lines, idx);
            const newReqName = `RPS_${bpNum}_${stepNumStr}_${String(webCounter).padStart(2, "0")}_${endpoint}`;
            if (m[2] !== newReqName) webRenamed++;
            result.push(line.replace(re, `$1${newReqName}$3`));
            handled = true; break;
          }
        }
        if (handled) continue;
      }
      result.push(line);
    }
    return { content: result.join(""), txRenamed, webRenamed };
  }

  const bpNum = options.bpOverride || detectBpNum(input);
  if (!bpNum) {
    return { output: input, log: ["ERROR: BP number tidak terdeteksi. Pastikan ada lr_start_transaction(\"BP001_...\") di dalam file."] };
  }

  const { content: output, txRenamed, webRenamed } = processContent(input, bpNum);
  const log = [`BP: ${bpNum}`, `Transaksi: ${txRenamed} di-rename`, `Web request: ${webRenamed} di-rename`];
  return { output, log };
}
