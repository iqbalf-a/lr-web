/**
 * POST /api/tools — jalankan perf-toolbox tool di server.
 * Body: { tool: string, input: string, options: object }
 * Response: { output: string, log: string[] }
 */

import { readJsonBody, sendJson, sendError } from "../http-utils.js";
import { run as runSnapshotIndexer } from "../tools/snapshotIndexer.js";
import { run as runTxIndexer } from "../tools/txIndexer.js";
import { run as runRawIndexer } from "../tools/rawIndexer.js";
import { run as runHarConverter } from "../tools/harConverter.js";
import { run as runActionIndexer } from "../tools/actionIndexer.js";
import { run as runSeqWrapper } from "../tools/seqWrapper.js";

const TOOLS = {
  snapshotIndexer: runSnapshotIndexer,
  txIndexer: runTxIndexer,
  rawIndexer: runRawIndexer,
  harConverter: runHarConverter,
  actionIndexer: runActionIndexer,
  seqWrapper: runSeqWrapper,
};

// HAR files can be large
const HAR_LIMIT = 20 * 1024 * 1024;

export async function handleToolsPost(req, res) {
  const body = await readJsonBody(req, { limit: HAR_LIMIT });
  const { tool, input, options } = body;

  if (!tool || typeof tool !== "string") {
    sendError(res, 400, "Field 'tool' wajib diisi.");
    return;
  }
  const fn = TOOLS[tool];
  if (!fn) {
    sendError(res, 400, `Tool tidak dikenal: ${tool}. Tersedia: ${Object.keys(TOOLS).join(", ")}`);
    return;
  }
  if (typeof input !== "string") {
    sendError(res, 400, "Field 'input' harus berupa string.");
    return;
  }

  const result = fn(input, options ?? {});
  sendJson(res, 200, result);
}
