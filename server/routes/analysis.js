/**
 * server/routes/analysis.js — endpoint query dashboard Analysis (asal: lra-web).
 *
 * Semua handler mengikuti gaya route table: `handler(req, res, url)`. Error dilempar ke
 * apiRouter, yang mengirim `{ error }` dengan status 500 (sama seperti lra-web).
 *
 * @duckdb/node-api adalah native addon: modul cache/errors di-import secara lazy supaya
 * `vite build` dan test VuGen tidak pernah memuat DuckDB.
 *
 * Author: Moh. Iqbal Firman Ardiansyah
 */

import { readJsonBody, sendJson } from "../http-utils.js";
import { startProgress } from "../analysis/progress.js";
import {
  loadSessionMetadata, requireSession, parseExtraNames, normalizeNameFilter, parseNameFilter,
} from "../analysis/api-helpers.js";

let cacheModule;
let errorsModule;
export const getCache = async () => (cacheModule ??= await import("../analysis/cache.js"));
const getErrors = async () => (errorsModule ??= await import("../analysis/errors.js"));

const num = (url, name) => Number(url.searchParams.get(name));
const range = (url) => [num(url, "start"), num(url, "end"), num(url, "granularity")];

async function dashboard(req, res, url) {
  const { queryDashboard } = await getCache();
  const cached = await requireSession(url, req.profile);
  sendJson(res, 200, await queryDashboard(cached, ...range(url), {
    maxSeriesPerGraph: num(url, "maxSeries") || undefined,
    focusGraphType: url.searchParams.get("focusGraphType") || undefined,
    focusMeasurementId: num(url, "focusMeasurementId"),
  }));
}

// GET (query string) dan POST (JSON body — dipakai saat filter nama terlalu panjang untuk URL).
async function transactions(req, res, url) {
  const { queryTransactions } = await getCache();
  let cached, start, end, limit, offset, namePrefix, nameFilter, order;
  if (req.method === "POST") {
    const body = await readJsonBody(req);
    if (!body.session) throw new Error("Parameter session wajib diisi.");
    cached = await loadSessionMetadata(body.session, req.profile);
    ({ start, end, limit, offset, namePrefix, order } = body);
    nameFilter = normalizeNameFilter(body.nameFilter);
  } else {
    cached = await requireSession(url, req.profile);
    const q = (name) => url.searchParams.get(name);
    [start, end, limit, offset, namePrefix, order] = ["start", "end", "limit", "offset", "namePrefix", "order"].map(q);
    nameFilter = parseNameFilter(url);
  }
  sendJson(res, 200, await queryTransactions(cached,
    Number(start), Number(end), Number(limit), Number(offset), namePrefix || "", nameFilter, order || "name"));
}

async function tpsSummary(req, res, url) {
  const { queryTpsSummary } = await getCache();
  const cached = await requireSession(url, req.profile);
  sendJson(res, 200, await queryTpsSummary(cached, ...range(url), num(url, "limit"), num(url, "offset"),
    url.searchParams.get("namePrefix") || "", parseNameFilter(url)));
}

async function tpsDetailSummary(req, res, url) {
  const { queryTpsDetailSummary } = await getCache();
  const cached = await requireSession(url, req.profile);
  sendJson(res, 200, await queryTpsDetailSummary(cached, ...range(url),
    url.searchParams.get("namePrefix") || "BP", parseNameFilter(url)));
}

async function tpsOverall(req, res, url) {
  const { queryTpsOverall } = await getCache();
  const cached = await requireSession(url, req.profile);
  sendJson(res, 200, await queryTpsOverall(cached, ...range(url),
    url.searchParams.get("namePrefix") || "BP", parseNameFilter(url)));
}

// tps-detail-series, tps-series, response-time-series: bentuk opsinya sama, beda default prefix.
function seriesRoute(fnName, defaultPrefix) {
  return async (req, res, url) => {
    const cache = await getCache();
    const cached = await requireSession(url, req.profile);
    sendJson(res, 200, await cache[fnName](cached, ...range(url), {
      maxSeries: num(url, "maxSeries") || undefined,
      namePrefix: url.searchParams.get("namePrefix") || defaultPrefix,
      extraNames: parseExtraNames(url),
      nameFilter: parseNameFilter(url),
    }));
  };
}

async function errors(req, res, url) {
  const progress = startProgress(url.searchParams.get("progress") ?? "");
  try {
    const { queryErrors } = await getErrors();
    // Session opsional di endpoint ini: panel Errors bisa jalan hanya dari path SqliteDb.db.
    const session = url.searchParams.get("session");
    const cached = session ? await loadSessionMetadata(session, req.profile) : null;
    const optionalNumber = (name) => {
      const raw = url.searchParams.get(name);
      return raw === null || raw === "" ? undefined : Number(raw);
    };
    const payload = await queryErrors(cached, {
      start: optionalNumber("start"),
      end: optionalNumber("end"),
      granularity: optionalNumber("granularity"),
      scriptId: optionalNumber("script"),
      errorCode: optionalNumber("code"),
      message: url.searchParams.get("message") || "",
      dbPath: url.searchParams.get("dbPath") || "",
      progress,
    });
    progress.done();
    sendJson(res, 200, payload);
  } catch (error) {
    progress.fail(error instanceof Error ? error.message : String(error));
    throw error;
  }
}

const HANDLERS = {
  dashboard,
  transactions,
  "tps-summary": tpsSummary,
  "tps-detail-summary": tpsDetailSummary,
  "tps-detail-series": seriesRoute("queryTpsDetailSeries", "BP"),
  "tps-overall": tpsOverall,
  "tps-series": seriesRoute("queryTpsSeries", ""),
  "response-time-series": seriesRoute("queryResponseTimeSeries", ""),
  errors,
};

/** Ambil handler query Analysis berdasarkan nama endpoint (tanpa `/api/`). */
export function handleAnalysisRoute(name) {
  const handler = HANDLERS[name];
  if (!handler) throw new Error(`Analysis route tidak dikenal: ${name}`);
  return handler;
}
