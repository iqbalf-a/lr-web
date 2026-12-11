/**
 * Seq Wrapper — wrap every web request with startTime/seq timing.
 * Replaces existing startTime+seq/tempSeq lines if present.
 *
 * Before (old 2-line):
 *   startTime = lr_start_timer();
 *   web_custom_request(...LAST);
 *   tempSeq = lr_end_timer(startTime);
 *   seq1 = compareDuration(seq1, tempSeq);
 *
 * After (compact):
 *   startTime = lr_start_timer();
 *   web_custom_request(...LAST);
 *   seq1 = compareDuration(seq1, lr_end_timer(startTime));
 *
 * @param {string} input
 * @param {{ seqVar?: string }} options
 * @returns {{ output: string, log: string[] }}
 */
export function run(input, options = {}) {
  const seqVar = (options.seqVar || "seq1").trim();

  const WEB_FUNCS = ["web_custom_request", "web_url", "web_submit_data", "web_submit_form", "web_rest"];
  const funcPat = WEB_FUNCS.map(f => f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const webFuncRe = new RegExp(`^(\\s*)(${funcPat})\\s*\\(`);
  const startTimeRe = /^\s*startTime\s*=\s*lr_start_timer\s*\(\s*\)\s*;/;
  // matches old-style tempSeq or seqN compareDuration lines
  const seqTrailingRe = /^\s*(tempSeq\s*=\s*lr_end_timer|seq\d+\s*=\s*compareDuration)\s*\(/;
  const lastLineRe = /\bLAST\b[^;]*;/;

  const lines = input.split("\n");
  const result = [];
  let changed = 0;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trimStart().startsWith("//")) { result.push(line); i++; continue; }

    const m = line.match(webFuncRe);
    if (m) {
      const indent = m[1];

      // Remove existing startTime line from result (look back past blank lines)
      let back = result.length - 1;
      while (back >= 0 && result[back].trim() === "") back--;
      if (back >= 0 && startTimeRe.test(result[back])) result.splice(back, 1);

      // Collect the full web request until LAST);
      const reqLines = [line];
      let done = lastLineRe.test(line);
      i++;
      while (!done && i < lines.length) {
        reqLines.push(lines[i]);
        done = lastLineRe.test(lines[i]);
        i++;
      }

      // Skip up to 2 existing trailing seq/tempSeq lines after LAST
      let skipped = 0;
      while (i < lines.length && skipped < 2 && seqTrailingRe.test(lines[i])) {
        i++; skipped++;
      }

      // Emit: startTime, request block, seq
      result.push(`${indent}startTime = lr_start_timer();`);
      result.push(...reqLines);
      result.push(`${indent}${seqVar} = compareDuration(${seqVar}, lr_end_timer(startTime));`);
      changed++;
      continue;
    }

    result.push(line);
    i++;
  }

  const log = changed > 0
    ? [`Web request dibungkus: ${changed}`, `Seq var: ${seqVar}`]
    : ["Tidak ada web request yang ditemukan."];
  return { output: result.join("\n"), log };
}
