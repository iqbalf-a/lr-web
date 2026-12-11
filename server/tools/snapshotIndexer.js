/**
 * Wrapper: lr-snapshot-indexer — renumber Snapshot=tN starting from 1 (or startIndex).
 * @param {string} input
 * @param {{ startIndex?: number }} options
 * @returns {{ output: string, log: string[] }}
 */
export function run(input, options = {}) {
  const startIndex = options.startIndex ?? 1;
  const log = [];
  let index = startIndex;
  let updated = 0;
  const output = input.replace(/(Snapshot=t)(\d+)/g, (_, prefix, oldNum) => {
    const newNum = index++;
    log.push(`Snapshot=t${oldNum} -> Snapshot=t${newNum}`);
    updated++;
    return prefix + newNum;
  });
  log.push(`Selesai: ${updated} snapshot di-reindex`);
  return { output, log };
}
