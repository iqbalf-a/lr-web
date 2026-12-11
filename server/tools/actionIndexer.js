/**
 * Action Indexer — wrap web request name with lr_eval_string + fresh sequential counter.
 *
 * Before: web_custom_request("RPS_BP000_01_02_logout",
 * After:  web_custom_request(lr_eval_string("RPS_{subTrans}_01_logout"),
 *
 * Counter is re-assigned sequentially (startStep, startStep+1, …).
 * Endpoint is the last _segment of the original name.
 *
 * @param {string} input
 * @param {{ paramName?: string, startStep?: number }} options
 * @returns {{ output: string, log: string[] }}
 */
export function run(input, options = {}) {
  const param = (options.paramName || "subTrans").trim();
  const startStep = options.startStep ?? 1;

  const WEB_REQUEST_FUNCS = ["web_custom_request", "web_submit_data", "web_url", "web_submit_form", "web_rest"];
  const funcPattern = WEB_REQUEST_FUNCS.map(f => f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");

  // Match first string arg of any web request function (any name, not only RPS_*)
  const re = new RegExp(`((?:${funcPattern})\\s*\\()"([^"]+)"`);

  let counter = startStep;
  let changed = 0;

  const result = input.split(/(?<=\n)/).map(line => {
    if (line.trimStart().startsWith("//")) return line;
    const m = line.match(re);
    if (!m) return line;
    // RPS_A_B_C_endpoint → keep last segment; otherwise strip extension
    const isRps = m[2].startsWith("RPS_");
    const endpoint = isRps
      ? (m[2].split("_").pop() || "unknown")
      : m[2].replace(/\.[^/.]+$/, "") || m[2];
    const newName = `lr_eval_string("RPS_{${param}}_${String(counter).padStart(2, "0")}_${endpoint}")`;
    counter++;
    changed++;
    return line.replace(re, `$1${newName}`);
  });

  const log = changed > 0
    ? [`Param: {${param}}`, `Web request diubah: ${changed}`]
    : ["Tidak ada web request yang ditemukan (web_url, web_custom_request, dll)."];
  return { output: result.join(""), log };
}
