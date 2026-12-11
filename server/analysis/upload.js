import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { startProgress } from "./progress.js";
import { addOwner } from "./api-helpers.js";
import { sendJson } from "../http-utils.js";
import { extractResultZip } from "./unzip.js";

// Path runtime selalu relatif ke process.cwd(), sama seperti .cache/ milik VuGen.
const UPLOAD_DIR = join(process.cwd(), ".loadrunner-uploads");
const MAX_UPLOAD_BYTES = Number(process.env.LR_MAX_UPLOAD_BYTES) || 8 * 2 ** 30;
const MAX_EXTRACT_BYTES = Number(process.env.LR_MAX_EXTRACT_BYTES) || 24 * 2 ** 30;

// Ingest DuckDB berat; antre satu per satu. inflight membuat ZIP identik yang datang bersamaan
// hanya di-ingest sekali.
let ingestQueue = Promise.resolve();
const inflight = new Map();

// openLoadRunnerCache melapor 0..100 untuk dirinya sendiri; dipetakan ke sisa rentang progres upload.
function scaled(progress, from, to) {
  const map = (value) => from + (to - from) * (value / 100);
  return {
    phase: (label, a, b) => progress.phase(label, map(a), map(b)),
    set: (fraction) => progress.set(fraction),
  };
}

async function ingestZip({ key, sha, zipPath, label, profile, progress }) {
  const { openLoadRunnerCache } = await import("./cache.js");
  const dir = join(UPLOAD_DIR, `x-${key}`);
  try {
    progress.phase("Extracting ZIP...", 25, 35);
    await extractResultZip(zipPath, dir, { maxBytes: MAX_EXTRACT_BYTES, onProgress: (fraction) => progress.set(fraction) });
    return await openLoadRunnerCache(dir, { progress: scaled(progress, 35, 100), key, fingerprint: sha, label, profile });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function handleUpload(req, res, url) {
  if (req.method !== "POST") return sendJson(res, 405, { error: "Method not allowed." });
  const total = Number(req.headers["content-length"]) || 0;
  if (total > MAX_UPLOAD_BYTES) {
    res.setHeader("Connection", "close");
    return sendJson(res, 413, { error: `The ZIP is larger than the ${(MAX_UPLOAD_BYTES / 2 ** 30).toFixed(1)} GB limit.` });
  }

  // eslint-disable-next-line no-control-regex -- sengaja membuang karakter kontrol dari nama file
  const label = basename(url.searchParams.get("name") || "result.zip").replace(/[\u0000-\u001f]/g, "").slice(0, 200) || "result.zip";
  const progress = startProgress(url.searchParams.get("progress") ?? "");
  const zipPath = join(UPLOAD_DIR, `tmp-${randomUUID()}.zip`);
  try {
    await mkdir(UPLOAD_DIR, { recursive: true });
    const hash = createHash("sha256");
    let received = 0;
    progress.phase("Uploading ZIP...", 0, 25);
    await pipeline(
      req,
      new Transform({
        transform(chunk, _encoding, callback) {
          received += chunk.length;
          if (received > MAX_UPLOAD_BYTES) return callback(new Error("The ZIP is larger than the upload limit."));
          hash.update(chunk);
          if (total) progress.set(received / total);
          callback(null, chunk);
        },
      }),
      createWriteStream(zipPath),
    );
    if (!received) throw new Error("The upload body is empty.");

    const sha = hash.digest("hex");
    const key = sha.slice(0, 24);
    let metadata = await addOwner(key, req.profile);
    if (!metadata) {
      let job = inflight.get(key);
      if (!job) {
        job = ingestQueue.then(() => ingestZip({ key, sha, zipPath, label, profile: req.profile, progress }));
        ingestQueue = job.catch(() => {});
        inflight.set(key, job);
        job.then(() => inflight.delete(key), () => inflight.delete(key));
      } else {
        progress.phase("Waiting for an identical ZIP that is already being processed...", 25, 99);
      }
      metadata = await job;
      // Peminta yang bukan pembuat job (ZIP identik bersamaan) ditambahkan sebagai owner.
      metadata = (await addOwner(key, req.profile)) ?? metadata;
    }
    progress.done();
    sendJson(res, 200, { session: key, result: metadata.result, cache: { rowCount: metadata.rowCount } });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    progress.fail(message);
    if (!res.headersSent) sendJson(res, 500, { error: message });
  } finally {
    await rm(zipPath, { force: true });
  }
}
