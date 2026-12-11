/**
 * vuser-api.js — Implementasi fungsi VuGen inti (plan §7.1).
 *
 * Fungsi ini di-bind ke objek `__vu` di runner.js, lalu dipanggil
 * oleh kode hasil transpile lewat `await __vu.web_url(...)`.
 *
 * Semua argumen string sudah melewati substitusi `{param}` di runner
 * (plan §7.2: substitusi runtime, bukan compile-time).
 *
 * Fungsi yang belum didukung diarahkan ke `__unsupportedCall` oleh transpiler.
 */

import { promises as fs } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { computeTimeValue } from "../project/parameters.js";

import { decodeBody, saveStepBody } from "../runs/store.js";
import { compileJsonPath, queryJsonPath } from "./jsonpath.js";
import { formatPrintf } from "./printf.js";

/** @typedef {import("./http-client.js").ResponseInfo} ResponseInfo */

/**
 * @typedef {Object} VuContext
 * @property {HttpClient} http
 * @property {Map<string, string>} params - Parameter runtime (lr_save_string, correlation)
 * @property {Map<string, { startMs: number, failed: boolean }>} transactions - transaksi terbuka (urutan = urutan dibuka)
 * @property {Map<string, "Pass"|"Fail">} transactionResults - hasil transaksi yang sudah selesai
 * @property {number} seq - counter step (runner), mulai 0
 * @property {number} runStartMs - epoch ms awal run
 * @property {string} cacheDir
 * @property {string} runId
 * @property {number} currentIteration
 * @property {Function} sendEvent - (type, data) => void
 * @property {string} currentFile
 * @property {number} currentLine
 * @property {Function} log - (level, msg) => void
 * @property {Function} __at - (file, line) => void
 * @property {Function} __unsupported - (raw, file, line) => void
 * @property {Function} __unsupportedCall - (name, file, line) => void
 * @property {Object} runOptions - { thinkTime: "ignore"|"run", insecureTLS: boolean, timeoutMs: number }
 */

/** @type {VuContext} */
let ctx = null;

/**
 * Runtime settings override dari web_set_rts_key("key=...", "Value=...", LAST).
 * Berlaku sampai diubah lagi (di LoadRunner juga persisten); direset saat __bind.
 * @type {Map<string, string>}
 */
const rtsKeys = new Map();

/** Info response terakhir untuk web_get_int_property */
let lastHttpInfo = { status: 0, downloadSize: 0, downloadTimeMs: 0 };

const PARAM_RE = /\{([^}]+)\}/g;
const PARAM_STRICT_RE = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

/** Correlation registry: array of { name, lb, rb, ord, regexp, saveParam } */
const correlationRegistry = [];

/** web_reg_find registry: array of { text, saveCount } */
const webRegFindRegistry = [];

/**
 * Bind context dari runner.
 * @param {VuContext} c
 */
export function __bind(c) {
  ctx = c;
  rtsKeys.clear();
  lastHttpInfo = { status: 0, downloadSize: 0, downloadTimeMs: 0 };
  correlationRegistry.length = 0;
  webRegFindRegistry.length = 0;
  autoHeaders.clear();
  nextHeaders.clear();
  timerStore.clear();
}

/** Helper: throw jika context belum siap */
function needCtx() {
  if (!ctx) throw new Error("vuser-api: context not bound (call __bind first)");
  return ctx;
}

/** Set parameter (lr_save_string) */
export function lr_save_string(value, name) {
  const { params, log } = needCtx();
  params.set(name, String(value ?? ""), "lr_save_string");
  log("info", `lr_save_string: ${name} = "${params.get(name)}"`);
  return 0;
}

/**
 * Simpan Unix timestamp ke parameter.
 * lr_save_timestamp("paramName", LAST)                  → 13 digit (ms, default)
 * lr_save_timestamp("paramName", "DIGITS=10", LAST)     → 10 digit (detik)
 * lr_save_timestamp("paramName", "DIGITS=13", LAST)     → 13 digit (ms)
 * "Offset=<detik>" opsional untuk menggeser waktu.
 */
export function lr_save_timestamp(paramName, ...attrs) {
  const { params, log } = needCtx();
  const opts = parseWebArgs(attrs);
  if (opts.Format) log("warn", `lr_save_timestamp: atribut "Format=${opts.Format}" is not a VuGen attribute; ignored`);
  const offset = parseInt(opts.Offset || "0", 10) || 0;
  const digits = parseInt(opts.Digits ?? opts.DIGITS ?? "13", 10) || 13;
  const nowMs = Date.now() + offset * 1000;
  const full = String(nowMs);                              // 13 digit
  const value = digits <= 10 ? String(Math.floor(nowMs / 1000)) : full.slice(0, digits);
  params.set(paramName, value, "lr_save_timestamp");
  log("info", `lr_save_timestamp: ${paramName} = "${value}" (${digits} digits)`);
  return 0;
}

/** web_save_timestamp_param("param", LAST) → ms sejak epoch (13 digit), sama seperti lr_save_timestamp default. */
export function web_save_timestamp_param(paramName) {
  const { params, log } = needCtx();
  const value = String(Date.now());
  params.set(paramName, value, "web_save_timestamp_param");
  log("info", `web_save_timestamp_param: ${paramName} = "${value}"`);
  return 0;
}

/** Set parameter dari nilai integer (lr_save_int) — disimpan sebagai string desimal */
export function lr_save_int(value, name) {
  const { params, log } = needCtx();
  params.set(name, String(Math.trunc(Number(value)) || 0), "lr_save_int");
  log("info", `lr_save_int: ${name} = "${params.get(name)}"`);
  return 0;
}

/** Jumlah elemen array parameter: baca {name}_count */
export function lr_paramarr_len(name) {
  const { params } = needCtx();
  return Number(params.get(`${name}_count`)) || 0;
}

/** Nilai elemen ke-i (1-based): baca {name}_i */
export function lr_paramarr_idx(name, index) {
  const { params } = needCtx();
  return params.get(`${name}_${index}`) ?? "";
}

/** Indeks acak 1..count; 0 bila array kosong */
export function lr_paramarr_random(name) {
  const { params } = needCtx();
  const count = Number(params.get(`${name}_count`)) || 0;
  if (count <= 0) return 0;
  return Math.floor(Math.random() * count) + 1;
}

/** Advance a single EachOccurrence parameter after it's been read */
function advanceOccurrenceParam(name, param, params) {
  const n = param.values.length;
  if (param.type === "Time" && param.timeFormat) {
    params.set(name, computeTimeValue(param.timeFormat, param.timeOffsetSec), `Time: ${param.timeFormat}`);
    return;
  }
  if (param.type === "RndNum") {
    params.set(name, String(Math.floor(Math.random() * (param.max - param.min + 1)) + param.min), `RndNum [${param.min}-${param.max}]`);
    return;
  }
  if (param.type !== "Table" || n === 0) return;
  if (param.selectNextRow === "SameLine") return;

  let nextIndex;
  if (param.selectNextRow === "Random") {
    nextIndex = Math.floor(Math.random() * n);
  } else if (param.selectNextRow === "Unique") {
    let found = false;
    for (let i = 1; i <= n; i++) {
      const candidate = (param.currentIndex + i) % n;
      if (!param.usedIndices.has(candidate)) {
        nextIndex = candidate;
        param.usedIndices.add(candidate);
        found = true;
        break;
      }
    }
    if (!found) {
      if (param.outOfRangePolicy === "Continue") return;
      if (param.outOfRangePolicy === "Abort") throw new Error(`Parameter "${name}" ran out of unique values (${n} rows, OutOfRangePolicy=Abort)`);
      param.usedIndices.clear();
      nextIndex = 0;
      param.usedIndices.add(0);
    }
  } else {
    if (param.currentIndex < n - 1) {
      nextIndex = param.currentIndex + 1;
    } else {
      if (param.outOfRangePolicy === "Continue") return;
      if (param.outOfRangePolicy === "Abort") throw new Error(`Parameter "${name}" ran out of values (${n} rows, OutOfRangePolicy=Abort)`);
      nextIndex = 0;
    }
  }
  param.currentIndex = nextIndex;
  params.set(name, param.values[nextIndex], `.dat: ${param.file}`);
}

/** Evaluasi parameter (lr_eval_string) — substitusi {param} */
export function lr_eval_string(str) {
  const { params, parameterFiles } = needCtx();
  if (typeof str !== "string") return String(str ?? "");
  const toAdvance = [];
  const result = str.replace(PARAM_RE, (_, key) => {
    const val = params.get(key);
    if (val === undefined) return `{${key}}`;
    if (parameterFiles) {
      const pf = parameterFiles.get(key);
      if (pf && pf.updateValueOn === "EachOccurrence") toAdvance.push([key, pf]);
    }
    return val;
  });
  for (const [name, pf] of toAdvance) advanceOccurrenceParam(name, pf, params);
  return result;
}

/** Output message ke log (format printf) */
export function lr_output_message(fmt, ...args) {
  needCtx().log("info", formatPrintf(fmt, args));
  return 0;
}

/** Error message ke log (format printf) */
export function lr_error_message(fmt, ...args) {
  needCtx().log("error", formatPrintf(fmt, args));
  return 0;
}

/**
 * lr_unmask — dekode string yang dimasking oleh VuGen (dipakai untuk password web_set_user).
 *
 * Algoritme: setiap pasangan hex → byte, XOR dengan (posisi + 1), stop di null byte.
 * Ini adalah pendekatan yang paling umum dilaporkan; jika hasil tidak terbaca (karakter
 * di luar printable ASCII), fungsi mengembalikan string kosong dan mencatat warning.
 *
 * Jika algoritme ini tidak cocok dengan versi LoadRunner yang dipakai untuk membuat script,
 * buat file `lr_unmask.json` di folder script dengan pemetaan:
 *   { "<masked_value>": "<password_asli>" }
 */
export function lr_unmask(masked) {
  const { log, unmaskMap } = needCtx();
  if (typeof masked !== "string" || masked.length === 0) return "";

  // Override dari lr_unmask.json (dimuat runner saat start, null = tidak ada file)
  if (unmaskMap && Object.prototype.hasOwnProperty.call(unmaskMap, masked)) {
    log("debug", `lr_unmask: override from lr_unmask.json`);
    return String(unmaskMap[masked]);
  }

  // Algoritme dekode: hex pairs XOR posisi+1
  if (!/^[0-9a-fA-F]+$/.test(masked) || masked.length % 2 !== 0) {
    log("warn", `lr_unmask: unknown format (not even-length hex): "${masked.substring(0, 20)}"`);
    return "";
  }
  let result = "";
  for (let i = 0; i < masked.length; i += 2) {
    const byte = parseInt(masked.substring(i, i + 2), 16);
    const key = (i / 2 + 1) & 0xFF;
    const c = byte ^ key;
    if (c === 0) break; // null terminator
    result += String.fromCharCode(c);
  }

  if (result && /^[\x20-\x7E]+$/.test(result)) {
    log("debug", `lr_unmask: dekode berhasil`);
    return result;
  }

  log("warn", `lr_unmask: can't decode; the algorithm may differ from the LoadRunner version used. Provide lr_unmask.json in the script folder: {"${masked}": "<original_password>"}`);
  return "";
}

/** lr_param_sprintf(paramName, format, ...args) — simpan hasil format printf ke parameter */
export function lr_param_sprintf(paramName, format, ...args) {
  const { params, log } = needCtx();
  const value = formatPrintf(format, args);
  params.set(String(paramName), value, "lr_param_sprintf");
  log("info", `lr_param_sprintf: ${paramName} = "${value}"`);
  return 0;
}

/** Think time */
export function lr_think_time(seconds) {
  const { runOptions, log } = needCtx();
  const secs = Number(seconds) || 0;
  if (runOptions.thinkTime === "run" && secs > 0) {
    log("info", `lr_think_time: sleeping ${secs}s`);
    return new Promise((resolve) => setTimeout(resolve, secs * 1000));
  }
  log("info", `lr_think_time: ignored (${secs}s)`);
  return Promise.resolve(0);
}

/** Nama transaksi terbuka paling dalam (dibuka paling akhir), atau null */
function innermostTransaction() {
  const open = [...needCtx().transactions.keys()];
  return open.length > 0 ? open[open.length - 1] : null;
}

/** Tandai semua transaksi yang sedang terbuka gagal (step gagal di dalamnya) */
function markTransactionsFailed() {
  for (const transaction of needCtx().transactions.values()) transaction.failed = true;
}

/** Status eksplisit LR_PASS / LR_FAIL (angka atau string lama) -> "Pass" | "Fail"; selain itu null (LR_AUTO) */
function explicitTransactionStatus(status) {
  if (status === 0 || status === "0" || status === "LR_PASS") return "Pass";
  if (status === 1 || status === "1" || status === "LR_FAIL") return "Fail";
  return null;
}

/** Hasil otomatis (LR_AUTO) transaksi terbuka: status paksa dari lr_set_transaction_status* menang atas deteksi step gagal */
function autoResult(transaction) {
  return transaction.forced ?? (transaction.failed ? "Fail" : "Pass");
}

/** Start transaction (boleh bersarang) */
export function lr_start_transaction(name) {
  const { transactions, transactionResults, log } = needCtx();
  if (transactions.has(name)) log("warn", `lr_start_transaction: transaction "${name}" is already open; restarted`);
  transactions.set(name, { startMs: Date.now(), failed: false, forced: null });
  transactionResults.delete(name);
  log("info", `lr_start_transaction: ${name}`);
  return 0;
}

/**
 * End transaction. `LR_AUTO` (2) -> Pass/Fail sesuai ada tidaknya step gagal sejak start;
 * `LR_PASS` (0) / `LR_FAIL` (1) dihormati. Angka maupun string lama ("LR_FAIL") diterima.
 */
export function lr_end_transaction(name, status = 2) {
  const c = needCtx();
  const transaction = c.transactions.get(name);
  if (!transaction) {
    c.log("warn", `lr_end_transaction: transaction "${name}" is not open`);
    return 1;
  }

  const durationMs = Date.now() - transaction.startMs;
  const result = explicitTransactionStatus(status) ?? autoResult(transaction);
  c.transactions.delete(name);
  c.transactionResults.set(name, result);

  c.log("info", `lr_end_transaction: ${name} ${result} ${durationMs}ms`);
  c.sendEvent("transaction", { iteration: c.currentIteration || 1, name, status: result, durationMs });
  return 0;
}

/**
 * Tutup semua transaksi yang masih terbuka dan catat hasilnya.
 * @param {boolean} forceFail true: semua jadi Fail; false: Pass/Fail otomatis per transaksi
 * @param {string} reason alasan untuk log
 */
function closeOpenTransactions(forceFail, reason) {
  const c = needCtx();
  for (const [name, transaction] of c.transactions) {
    const durationMs = Date.now() - transaction.startMs;
    const result = forceFail ? "Fail" : autoResult(transaction);
    c.transactionResults.set(name, result);
    c.log("warn", `Transaction "${name}" closed as ${result} because ${reason}`);
    c.sendEvent("transaction", { iteration: c.currentIteration || 1, name, status: result, durationMs });
  }
  c.transactions.clear();
}

/** Dipanggil runner saat iterasi berhenti karena error: transaksi yang masih terbuka dicatat `Fail`. */
export function __failOpenTransactions() {
  closeOpenTransactions(true, "the iteration stopped on an error");
}

/** Dipanggil runner saat iterasi diakhiri `lr_exit`: `Fail` bila statusnya LR_FAIL, selain itu otomatis per transaksi. */
export function __endOpenTransactionsOnExit(status) {
  closeOpenTransactions(status === 1, "lr_exit");
}

/**
 * lr_set_transaction_status_by_name(status, name) — paksa status transaksi yang SEDANG TERBUKA
 * (LR_PASS/LR_FAIL). Dipakai lr_end_transaction(..., LR_AUTO) berikutnya. Transaksi yang tidak
 * terbuka (belum dimulai / sudah ditutup): warning, tanpa efek. Status selain PASS/FAIL diabaikan.
 */
export function lr_set_transaction_status_by_name(status, name) {
  const { transactions, log } = needCtx();
  const result = explicitTransactionStatus(status);
  const transaction = transactions.get(String(name));
  if (!result) {
    log("warn", `lr_set_transaction_status_by_name: invalid status ${status} (must be LR_PASS/LR_FAIL)`);
    return 1;
  }
  if (!transaction) {
    log("warn", `lr_set_transaction_status_by_name: transaction "${name}" is not open`);
    return 1;
  }
  transaction.forced = result;
  log("info", `lr_set_transaction_status_by_name: ${name} -> ${result}`);
  return 0;
}

/** lr_set_transaction_status(status) — seperti _by_name, untuk transaksi terbuka paling dalam */
export function lr_set_transaction_status(status) {
  const name = innermostTransaction();
  if (name === null) {
    needCtx().log("warn", "lr_set_transaction_status: no open transaction");
    return 1;
  }
  return lr_set_transaction_status_by_name(status, name);
}

/** LR_FAIL (1) bila transaksi itu gagal (terbuka atau sudah selesai), selain itu LR_PASS (0) */
export function lr_get_transaction_status(name) {
  const { transactions, transactionResults } = needCtx();
  const open = transactions.get(name);
  if (open) return autoResult(open) === "Fail" ? 1 : 0;
  return transactionResults.get(name) === "Fail" ? 1 : 0;
}

/** Catat transaksi langsung: durasi dalam detik (seperti LoadRunner), status LR_PASS/LR_FAIL (LR_AUTO -> Pass) */
export function lr_set_transaction(name, duration, status = 2) {
  const c = needCtx();
  const result = explicitTransactionStatus(status) ?? "Pass";
  const durationMs = Math.round((Number(duration) || 0) * 1000 * 1000) / 1000; // detik -> ms (3 desimal)
  c.transactionResults.set(name, result);
  c.log("info", `lr_set_transaction: ${name} ${result} ${durationMs}ms`);
  c.sendEvent("transaction", { iteration: c.currentIteration || 1, name, status: result, durationMs });
  return 0;
}

const EXIT_MODE_NAMES = ["LR_EXIT_VUSER", "LR_EXIT_ACTION_AND_CONTINUE", "LR_EXIT_ITERATION_AND_CONTINUE", "LR_EXIT_VUSER_AFTER_ITERATION", "LR_EXIT_VUSER_AFTER_ACTION"];
const EXIT_STATUS_NAMES = ["LR_PASS", "LR_FAIL", "LR_AUTO"];

/**
 * Sinyal `lr_exit` yang menghentikan unit (iterasi/action) saat ini. BUKAN Error biasa:
 * runner (`runUnit`) menanganinya sebagai akhir normal unit dengan status dari `status`.
 */
export class __VuserExit {
  /** @param {number} mode 0..2 @param {number} status 0=PASS 1=FAIL 2=AUTO */
  constructor(mode, status) {
    this.mode = mode;
    this.status = status;
  }
}

/** Mode/status (angka atau nama string lama) -> indeks, atau -1 */
function exitIndex(value, names) {
  if (typeof value === "string" && names.includes(value)) return names.indexOf(value);
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n < names.length ? n : -1;
}

/**
 * lr_exit — keluar dari iterasi/action/Vuser.
 * - ITERATION_AND_CONTINUE (2) / ACTION_AND_CONTINUE (1): akhiri iterasi ini, lanjut iterasi berikutnya.
 * - VUSER (0): hentikan iterasi tersisa dan langsung ke vuser_end.
 * - VUSER_AFTER_ITERATION (3) / VUSER_AFTER_ACTION (4): selesaikan iterasi ini (kode setelah lr_exit tetap
 *   jalan), lalu tidak ada iterasi baru; vuser_end tetap jalan.
 * Status: LR_FAIL (1) = iterasi failed, LR_PASS (0) = passed, LR_AUTO (2, default) = failed bila ada step gagal.
 */
export function lr_exit(mode, status = 2) {
  const c = needCtx();
  const modeIndex = exitIndex(mode, EXIT_MODE_NAMES);
  if (modeIndex < 0) return concludeFailure("lr_exit", "", `unknown mode: ${mode}`);
  const statusIndex = Math.max(0, exitIndex(status, EXIT_STATUS_NAMES) === -1 ? 2 : exitIndex(status, EXIT_STATUS_NAMES));

  c.log("info", `lr_exit: ${EXIT_MODE_NAMES[modeIndex]} ${EXIT_STATUS_NAMES[statusIndex]}`);
  if (modeIndex >= 3) {
    c.exitRequest = { mode: modeIndex, status: statusIndex };
    return 0;
  }
  throw new __VuserExit(modeIndex, statusIndex);
}

/** Header permanen (web_add_auto_header): dikirim di setiap request sampai dibersihkan */
const autoHeaders = new Map();
/** Header sekali pakai (web_add_header): hanya untuk request berikutnya */
const nextHeaders = new Map();

export function web_add_header(name, value) {
  const { log } = needCtx();
  const resolved = substituteParams(String(value ?? "")); // {param} disubstitusi saat fungsi dipanggil (seperti VuGen)
  nextHeaders.set(String(name).toLowerCase(), resolved);
  log("info", `web_add_header: ${name} = ${resolved}`);
  return 0;
}

export function web_add_auto_header(name, value) {
  const { log } = needCtx();
  const resolved = substituteParams(String(value ?? "")); // {param} disubstitusi saat fungsi dipanggil (seperti VuGen)
  autoHeaders.set(String(name).toLowerCase(), resolved);
  log("info", `web_add_auto_header: ${name} = ${resolved}`);
  return 0;
}

/** Hapus semua auto header */
export function web_cleanup_auto_headers() {
  autoHeaders.clear();
  return 0;
}

/**
 * web_remove_auto_header — cabut auto header (nama case-insensitive). Header sekali pakai tidak terpengaruh.
 * Argumen: "Nama-Header", [atribut], LAST. `ImplicitGen=` (header hasil rekaman) diabaikan dengan warning.
 */
export function web_remove_auto_header(name, ...rest) {
  const { log } = needCtx();
  for (const arg of rest) {
    if (arg === "LAST") break;
    if (typeof arg === "string" && arg.includes("=")) log("warn", `web_remove_auto_header("${name}"): attribute ${arg.split("=")[0]} ignored`);
  }
  const removed = autoHeaders.delete(String(name).toLowerCase());
  log("info", `web_remove_auto_header: ${name}${removed ? "" : " (not set)"}`);
  return 0;
}

/**
 * web_revert_auto_header — kembalikan header ke perilaku awal. Runtime ini tidak membuat header implisit,
 * jadi artinya sama dengan mencabut auto header yang ditambahkan script.
 */
export function web_revert_auto_header(name) {
  const { log } = needCtx();
  const removed = autoHeaders.delete(String(name).toLowerCase());
  log("info", `web_revert_auto_header: ${name}${removed ? "" : " (not set)"}`);
  return 0;
}

/**
 * Gabungkan header request: auto < next < eksplisit (argumen fungsi web_*).
 * `consume`: kosongkan header sekali pakai (dipanggil tepat saat request dikirim).
 *
 * @param {Record<string, string>} explicit
 * @param {{ consume?: boolean }} [options]
 */
function mergeRequestHeaders(explicit = {}, { consume = false } = {}) {
  const browserHeaders = needCtx().runOptions?.browserHeaders ?? {};
  const headers = { ...browserHeaders, ...Object.fromEntries(autoHeaders), ...Object.fromEntries(nextHeaders), ...explicit };
  if (consume) nextHeaders.clear();
  return headers;
}

/**
 * web_rest — REST API request (VuGen web_rest function)
 * Supports: URL, Method, Body, Header, Snapshot, LAST
 * Similar to web_custom_request but with REST-specific defaults
 */
export async function web_rest(name, ...args) {
  const { log } = needCtx();

  const opts = parseWebArgs(args);
  const url = opts.URL || opts.Url || opts.url;
  const method = (opts.Method || opts.method || "POST").toUpperCase();
  const body = opts.Body || opts.body || "";
  const snapshotName = opts.Snapshot || opts.snapshot;

  if (!url) {
    log("error", `web_rest("${name}"): missing URL`);
    return -1;
  }

  // Header eksplisit dari argumen (auto/next header digabung di sendRequest)
  const headers = {};
  if (opts.Header) {
    // Header can be array of "Name: Value" or object
    if (Array.isArray(opts.Header)) {
      for (const h of opts.Header) {
        const [key, ...valParts] = h.split(":");
        if (key && valParts.length > 0) {
          headers[key.trim().toLowerCase()] = valParts.join(":").trim();
        }
      }
    } else if (typeof opts.Header === "object") {
      for (const [key, value] of Object.entries(opts.Header)) {
        headers[key.trim().toLowerCase()] = String(value);
      }
    }
  }
  const finalUrl = substituteParams(url);
  log("info", `web_rest: ${name} ${method} -> ${finalUrl}`);

  return sendRequest({
    type: "web_rest",
    name,
    snapshotName,
    method,
    url: finalUrl,
    explicitHeaders: headers,
    defaultContentType: opts.EncType || opts.enctype || "application/json",
    body: substituteParams(body),
  });
}

/**
 * web_url — GET request sederhana.
 * Argumen: "URL=...", "TargetFrame=", "Resource=", "RecContentType=", "Referer=", "Mode=", "Snapshot=...", LAST
 */
export async function web_url(name, ...args) {
  const { log } = needCtx();

  // Parse named arguments from args array
  const opts = parseWebArgs(args);
  const url = opts.URL || opts.Url || opts.url;
  const snapshotName = opts.Snapshot || opts.snapshot;
  if (!url) {
    log("error", `web_url("${name}"): missing URL`);
    return -1;
  }

  log("info", `web_url: ${name} -> ${url}`);

  return sendRequest({ type: "web_url", name, snapshotName, method: "GET", url, explicitHeaders: opts.headers });
}

/**
 * web_custom_request — Request kustom (method, body, dll).
 * Argumen: "URL=...", "Method=...", "Body=...", "EncType=...", "Referer=", "Mode=", "Snapshot=...", LAST
 */
export async function web_custom_request(name, ...args) {
  const { log } = needCtx();

  const opts = parseWebArgs(args);
  const url = opts.URL || opts.Url || opts.url;
  const snapshotName = opts.Snapshot || opts.snapshot;
  const method = (opts.Method || opts.method || "POST").toUpperCase();
  const body = opts.Body || opts.body || "";
  const encType = opts.EncType || opts.enctype || "application/x-www-form-urlencoded";

  if (!url) {
    log("error", `web_custom_request("${name}"): missing URL`);
    return -1;
  }

  log("info", `web_custom_request: ${name} ${method} -> ${url}`);

  return sendRequest({
    type: "web_custom_request",
    name,
    snapshotName,
    method,
    url,
    explicitHeaders: opts.headers,
    defaultContentType: encType,
    body: substituteParams(body),
  });
}

/**
 * web_submit_data — POST dengan data ITEMDATA/ENDITEM.
 * Argumen: "Action=...", "Method=...", "Mode=...", ITEMDATA, "Name=...", "Value=...", ENDITEM, ..., LAST
 */
export async function web_submit_data(name, ...args) {
  const { log } = needCtx();

  const opts = parseWebArgs(args);
  const url = opts.Action || opts.URL || opts.Url || opts.url;
  const method = (opts.Method || opts.method || "POST").toUpperCase();

  if (!url) {
    log("error", `web_submit_data("${name}"): missing Action/URL`);
    return -1;
  }

  // Parse ITEMDATA/ENDITEM pairs from remaining args
  const formData = [];
  let inItemData = false;
  let currentName = null;

  for (const arg of args) {
    if (arg === "LAST" || arg === '"LAST"') break;
    if (arg === "ITEMDATA" || arg === '"ITEMDATA"') {
      inItemData = true;
      continue;
    }
    if (arg === "ENDITEM" || arg === '"ENDITEM"') {
      currentName = null;
      continue;
    }
    if (!inItemData) continue;
    if (typeof arg !== "string") continue;

    const eq = arg.indexOf("=");
    if (eq <= 0) continue;
    const key = arg.slice(0, eq).trim();
    const value = arg.slice(eq + 1).trim();

    if (key === "Name") {
      currentName = value;
    } else if (key === "Value" && currentName !== null) {
      formData.push({ name: currentName, value });
      currentName = null;
    }
  }

  const contentType = mergeRequestHeaders(opts.headers)["content-type"] || "application/x-www-form-urlencoded";

  // GET: ITEMDATA menjadi URL query parameters (body pada GET diabaikan server)
  // POST/PUT/PATCH: ITEMDATA menjadi request body
  let finalUrl = substituteParams(url);
  let body = "";

  if (method === "GET" || method === "HEAD" || method === "DELETE") {
    if (formData.length > 0) {
      const qs = new URLSearchParams(formData.map(f => [f.name, substituteParams(f.value)])).toString();
      finalUrl += (finalUrl.includes("?") ? "&" : "?") + qs;
    }
  } else {
    if (contentType.includes("multipart/form-data")) {
      const boundary = `----VuGenWeb${Date.now().toString(36)}`;
      const parts = formData.map(f => {
        const val = substituteParams(f.value);
        return `--${boundary}\r\nContent-Disposition: form-data; name="${f.name}"\r\n\r\n${val}`;
      });
      body = parts.join("\r\n") + `\r\n--${boundary}--\r\n`;
      opts.headers = { ...opts.headers, "content-type": `multipart/form-data; boundary=${boundary}` };
    } else {
      body = new URLSearchParams(formData.map(f => [f.name, substituteParams(f.value)])).toString();
    }
  }

  log("info", `web_submit_data: ${name} ${method} -> ${finalUrl} (${formData.length} fields)`);

  return sendRequest({
    type: "web_submit_data",
    name,
    snapshotName: opts.Snapshot,
    method,
    url: finalUrl,
    explicitHeaders: opts.headers,
    defaultContentType: method === "GET" ? undefined : contentType,
    body: method === "GET" ? undefined : body,
  });
}

/**
 * web_submit_form — Simplified form submission.
 * Argumen: "Action=...", "Method=...", "Mode=...", ITEMDATA, "Name=...", "Value=...", ENDITEM, ..., LAST
 */
export async function web_submit_form(name, ...args) {
  return web_submit_data(name, ...args);
}

/** NotFound=ERROR (default, step stop) | WARNING (lewati) | EMPTY (simpan string kosong, lanjut) */
const notFoundMode = (opts) => String(opts.NotFound ?? opts.notfound ?? "ERROR").toUpperCase();

/**
 * web_reg_save_param — Register correlation rule (left/right boundary).
 * Argumen: "LB=...", "RB=...", "Ord=...", "SaveParam=...", LAST
 */
export function web_reg_save_param(paramName, ...args) {
  const { log } = needCtx();
  const opts = parseWebArgs(args);

  const ordRaw = String(opts.Ord || opts.ord || "1").toUpperCase();
  const rule = {
    name: paramName,
    lb: opts.LB || opts.lb || "",
    rb: opts.RB || opts.rb || "",
    ord: ordRaw === "ALL" ? "ALL" : parseInt(ordRaw, 10) || 1,
    regexp: null,
    saveParam: opts.SaveParam || opts.saveparam || paramName,
    scope: (opts.Scope || opts.scope || "BODY").toUpperCase(),
    notFound: notFoundMode(opts),
  };

  correlationRegistry.push(rule);
  log("info", `web_reg_save_param: registered "${paramName}" LB="${rule.lb}" RB="${rule.rb}" Ord=${rule.ord} Scope=${rule.scope}`);
  return 0;
}

/**
 * web_reg_save_param_ex — Extended correlation (supports regexp).
 * Argumen: "ParamName=...", "LB=...", "RB=...", "RegExp=...", "Ord=...", LAST
 */
export function web_reg_save_param_ex(...args) {
  const { log } = needCtx();
  const opts = parseWebArgs(args);

  const paramName = opts.ParamName || opts.paramname;
  if (!paramName) {
    log("error", `web_reg_save_param_ex: missing ParamName`);
    return -1;
  }

  const lb = opts.LB || opts.lb || "";
  const rb = opts.RB || opts.rb || "";
  const regexp = opts.RegExp || opts.regexp || null;
  // LB, RB, RegExp kosong = simpan seluruh isi scope; tanpa Scope eksplisit berarti ALL (header + body)
  const defaultScope = !lb && !rb && !regexp ? "ALL" : "BODY";
  let compiledRe = null;
  let regexpError = null;
  if (regexp) {
    try { compiledRe = new RegExp(regexp, "g"); } catch (e) {
      regexpError = `Invalid RegExp: ${e.message}`;
      log("error", `web_reg_save_param_ex: ${regexpError}`);
    }
  }
  const rule = {
    name: paramName,
    lb,
    rb,
    ord: (() => { const o = String(opts.Ord || opts.ord || "1").toUpperCase(); return o === "ALL" ? "ALL" : parseInt(o, 10) || 1; })(),
    regexp,
    compiledRe,
    regexpError,
    saveParam: opts.SaveParam || opts.saveparam || paramName,
    scope: (opts.Scope || opts.scope || defaultScope).toUpperCase(),
    notFound: notFoundMode(opts),
  };

  correlationRegistry.push(rule);
  if (regexpError) return -1;
  log("info", `web_reg_save_param_ex: registered "${paramName}" ${rule.regexp ? `RegExp="${rule.regexp}"` : `LB="${rule.lb}" RB="${rule.rb}"`} Ord=${rule.ord} Scope=${rule.scope}`);
  return 0;
}

/**
 * web_reg_save_param_regexp — Regex-based correlation.
 * Argumen: "ParamName=...", "RegExp=...", "Group=...", "Ord=...", LAST
 * Group=N — capture group ke-N (default 1); Ord=N — kemunculan ke-N dari regex (default 1).
 */
export function web_reg_save_param_regexp(...args) {
  const { log } = needCtx();
  const opts = parseWebArgs(args);

  const paramName = opts.ParamName || opts.paramname;
  const regexp = opts.RegExp || opts.regexp;
  if (!paramName || !regexp) {
    log("error", `web_reg_save_param_regexp: missing ParamName or RegExp`);
    return -1;
  }

  let compiledRe = null;
  let regexpError = null;
  try { compiledRe = new RegExp(regexp, "g"); } catch (e) {
    // Rule tetap didaftarkan supaya request berikutnya ditandai error (R7), bukan lolos diam-diam.
    regexpError = `Invalid RegExp: ${e.message}`;
    log("error", `web_reg_save_param_regexp: ${regexpError}`);
  }
  const rule = {
    name: paramName,
    lb: "",
    rb: "",
    ord: parseInt(opts.Ord || opts.ord || "1", 10),
    group: parseInt(opts.Group || opts.group || "1", 10),
    regexp,
    compiledRe,
    regexpError,
    scope: (opts.Scope || opts.scope || "BODY").toUpperCase(),
    saveParam: opts.SaveParam || opts.saveparam || paramName,
    notFound: notFoundMode(opts),
  };

  correlationRegistry.push(rule);
  if (regexpError) return -1;
  log("info", `web_reg_save_param_regexp: registered "${paramName}" RegExp="${regexp}" Group=${rule.group} Ord=${rule.ord} Scope=${rule.scope}`);
  return 0;
}

/** Atribut web_reg_save_param_json yang dikenal; lainnya diabaikan dengan warning */
const JSON_PARAM_ATTRIBUTES = new Set(["ParamName", "QueryString", "Scope", "SelectAll", "NotFound", "Ordinal"]);

/**
 * web_reg_save_param_json — Register correlation dari body JSON (berlaku untuk request berikutnya).
 * Argumen: "ParamName=x", "QueryString=<jsonpath>", SEARCH_FILTERS, "Scope=BODY", ["SelectAll=Yes|No"],
 *   ["NotFound=Error|Warning"], ["Ordinal=n"], LAST
 * JSONPath subset: $, .nama, ..nama, [n], [*], ['nama'] (lihat jsonpath.js).
 * `Scope=ALL` (dipakai script KOPRA) diperlakukan sebagai BODY; scope lain diabaikan dengan warning.
 */
export function web_reg_save_param_json(...args) {
  const { log } = needCtx();
  const opts = parseWebArgs(args);

  const name = opts.ParamName;
  const query = opts.QueryString;
  if (!name) return concludeFailure("web_reg_save_param_json", "", "attribute ParamName is required");
  if (!query) return concludeFailure("web_reg_save_param_json", "", `attribute QueryString is required (ParamName=${name})`);

  // Substitute {param} in query before compiling so filter values like {fileNameUpload} resolve correctly.
  const resolvedQuery = substituteParams(query);

  let segments;
  try {
    segments = compileJsonPath(resolvedQuery);
  } catch (error) {
    return concludeFailure("web_reg_save_param_json", "", `ParamName=${name}: ${error.message}`);
  }

  for (const key of Object.keys(opts)) {
    if (key !== "headers" && !JSON_PARAM_ATTRIBUTES.has(key)) log("warn", `web_reg_save_param_json "${name}": unknown attribute ${key}; ignored`);
  }

  const scope = String(opts.Scope ?? "BODY").toUpperCase();
  if (scope !== "BODY" && scope !== "ALL") log("warn", `web_reg_save_param_json "${name}": Scope=${opts.Scope} is not supported yet; using BODY`);

  let selectAll = /^yes$/i.test(opts.SelectAll ?? "");
  let ordinal = 1;
  if (opts.Ordinal !== undefined) {
    if (/^all$/i.test(opts.Ordinal)) selectAll = true;
    else if (/^[1-9]\d*$/.test(opts.Ordinal)) ordinal = Number(opts.Ordinal);
    else log("warn", `web_reg_save_param_json "${name}": invalid Ordinal=${opts.Ordinal}; using 1`);
  }

  correlationRegistry.push({
    kind: "json",
    name,
    query,
    segments,
    selectAll,
    ordinal,
    notFoundIsError: !/^warning$/i.test(opts.NotFound ?? ""),
  });
  log("info", `web_reg_save_param_json: registered "${name}" QueryString=${query}${selectAll ? " SelectAll=Yes" : ordinal > 1 ? ` Ordinal=${ordinal}` : ""}`);
  return 0;
}

/**
 * web_reg_find — Register content check.
 * Argumen: "Text=...", "SaveCount=...", LAST
 */
export function web_reg_find(...args) {
  const { log } = needCtx();
  const opts = parseWebArgs(args);

  const text = opts.Text || opts.text;
  if (!text) {
    log("error", `web_reg_find: missing Text`);
    return -1;
  }

  const failAttr = String(opts.Fail || opts.fail || "NotFound").toUpperCase();
  const rule = {
    text: substituteParams(text),
    saveCount: opts.SaveCount || opts.savecount || null,
    scope: String(opts.Search ?? opts.search ?? "ALL").toUpperCase(),
    failOnFound: failAttr === "FOUND",
    notFound: notFoundMode(opts),
  };

  webRegFindRegistry.push(rule);
  log("info", `web_reg_find: registered Text="${rule.text}"`);
  return 0;
}

/**
 * web_add_cookie — Add cookie to jar.
 * Argumen: "name=value; DOMAIN=host; PATH=/; ...", LAST
 * `{param}` disubstitusi; DOMAIN= menentukan host konteks (fallback: URL request terakhir).
 */
export async function web_add_cookie(...args) {
  const { http, log } = needCtx();
  const raw = args[0];
  if (!raw || typeof raw !== "string") {
    log("error", `web_add_cookie: missing cookie string`);
    return -1;
  }

  const cookieStr = substituteParams(raw);
  const domain = /(?:^|;)\s*domain\s*=\s*([^;\s]+)/i.exec(cookieStr)?.[1]?.replace(/^\./, "");
  const secure = /(?:^|;)\s*secure\s*(?:;|$)/i.test(cookieStr);
  const url = domain ? `${secure ? "https" : "http"}://${domain}/` : http.lastUrl || "http://localhost/";

  const result = await http.addCookie(cookieStr, url);
  if (!result.ok) {
    log("warn", `web_add_cookie ditolak: ${result.error} (${cookieStr})`);
    return -1;
  }
  log("info", `web_add_cookie: ${cookieStr}`);
  return 0;
}

/**
 * web_cleanup_cookies — Clear cookie jar.
 */
export function web_cleanup_cookies() {
  const { http, log } = needCtx();
  http.clearCookies();
  log("info", `web_cleanup_cookies: cleared`);
  return 0;
}

/**
 * web_set_user — Set user credentials (basic auth).
 * Argumen: "username:password", "host:port", LAST
 */
export function web_set_user(...args) {
  const { log, http } = needCtx();
  const credentials = lr_eval_string(args[0] ?? "");
  const [username, ...rest] = credentials.split(":");
  const password = rest.join(":");
  http.setCredentials(username, password);
  log("info", `web_set_user: ${username}:*** @ ${lr_eval_string(args[1] ?? "")}`);
  return 0;
}

/** Parse argumen style VuGen: "Key=Value", "Key=Value", LAST */
function parseWebArgs(args) {
  const result = { headers: {} };
  for (const arg of args) {
    if (arg === "LAST" || arg === '"LAST"') break;
    if (typeof arg !== "string") continue;
    const eq = arg.indexOf("=");
    if (eq <= 0) continue;
    const key = arg.slice(0, eq).trim();
    const value = arg.slice(eq + 1); // no trim — values like RB=\r\n must keep their CR/LF bytes
    // Handle known headers
    if (key.toLowerCase() === "referer") {
      if (value !== "") result.headers.referer = value; // "Referer=" kosong: tidak ada header
    } else {
      result[key] = value;
    }
  }
  return result;
}

/** Substitute {param} in string using current params */
function substituteParams(str) {
  if (typeof str !== "string") return str;
  const { params } = needCtx();
  return str.replace(PARAM_STRICT_RE, (match, key) => {
    const val = params.get(key);
    if (val === undefined) {
      needCtx().log("warn", `Parameter "{${key}}" not found, leaving as-is`);
      return match;
    }
    return val;
  });
}

/** Panjang maksimum nilai variabel C yang dikirim ke UI */
const VAR_VALUE_MAX = 300;

/** Nilai variabel C -> teks untuk tabel (angka apa adanya, string dipotong, larik/objek sebagai JSON ringkas) */
function formatCValue(value) {
  let text;
  if (value === null || value === undefined) text = "NULL";
  else if (typeof value === "boolean") text = value ? "1" : "0";
  else if (typeof value === "object") text = JSON.stringify(value);
  else text = String(value);
  return text.length > VAR_VALUE_MAX ? `${text.slice(0, VAR_VALUE_MAX)}…` : text;
}

/** Variabel C yang terlihat di baris step saat ini: [{ name, type, value }] (kosong bila tidak ada getter) */
function captureVars(c) {
  if (typeof c.currentVars !== "function") return [];
  try {
    return c.currentVars().map(([name, value, type]) => ({ name, type, value: formatCValue(value) }));
  } catch {
    return []; // variabel belum diinisialisasi (TDZ) atau getter rusak: jangan menggagalkan step
  }
}

/** Perubahan parameter VuGen sejak step sebelumnya (kosong bila params bukan TrackedParams, mis. di unit test) */
function drainParamChanges(c) {
  return typeof c.params?.drain === "function" ? c.params.drain() : [];
}

/** Batas bodyPreview request (karakter) */
const BODY_PREVIEW_MAX = 100_000;

/** Ringkas body request untuk ditampilkan (≤ 100 KB) */
function previewBody(body) {
  if (body === undefined || body === null) return "";
  const text = Buffer.isBuffer(body) ? body.toString("utf8") : String(body);
  return text.length > BODY_PREVIEW_MAX ? text.slice(0, BODY_PREVIEW_MAX) : text;
}

/** Pesan error request yang mudah dibaca (timeout, koneksi ditolak, dst.) */
function describeRequestError(error, timeoutMs) {
  if (error?.name === "AbortError") return `timeout after ${timeoutMs} ms`;
  const code = error?.cause?.code ?? error?.code;
  const message = error instanceof Error ? error.message : String(error);
  return code && !message.includes(code) ? `${message} (${code})` : message;
}

/** Hasil akhir step gagal: tandai transaksi, catat log, lalu lempar kecuali continueOnError */
function concludeFailure(type, name, problem) {
  const c = needCtx();
  const { log, runOptions } = c;
  const label = name ? `${type} "${name}"` : type;
  markTransactionsFailed();
  c.stepFailures = (c.stepFailures ?? 0) + 1;
  log("error", `${label} failed: ${problem}`);
  if (runOptions.continueOnError) return 1; // LR_FAIL, script lanjut
  throw new Error(`${label}: ${problem}`);
}

/**
 * Kirim request lalu proses response. Satu jalur untuk semua web_* yang melakukan request.
 *
 * @param {{ type: string, name: string, snapshotName?: string, method: string, url: string,
 *   explicitHeaders?: Record<string, string>, defaultContentType?: string, body?: string }} spec
 */
async function sendRequest({ type, name, snapshotName, method, url, explicitHeaders = {}, defaultContentType, body }) {
  const c = needCtx();
  const finalUrl = substituteParams(url);
  // Substitute {param} in explicit headers (Referer=, etc.) — auto/next headers are already substituted at set-time
  const resolvedExplicit = Object.fromEntries(
    Object.entries(explicitHeaders).map(([k, v]) => [k, substituteParams(String(v ?? ""))])
  );
  const headers = mergeRequestHeaders(resolvedExplicit, { consume: true });
  if (body && defaultContentType && !headers["content-type"]) headers["content-type"] = defaultContentType;

  // Notify UI that a request is about to start (for live step highlight)
  c.sendEvent("stepPending", {
    seq: c.seq + 1,
    type,
    name: substituteParams(name),
    method,
    url: finalUrl,
    file: c.currentFile || "",
    line: c.currentLine || 0,
    iteration: c.currentIteration || 1,
    transaction: innermostTransaction(),
  });

  let resp;
  try {
    resp = await c.http.doRequest({
      method,
      url: finalUrl,
      headers,
      body: body || undefined,
      followRedirects: true,
      timeoutMs: c.runOptions.timeoutMs,
    });
  } catch (error) {
    const problem = describeRequestError(error, c.runOptions.timeoutMs);
    emitFailedRequestStep({ type, name, snapshotName, method, url: finalUrl, headers, body, problem });
    return concludeFailure(type, name, problem);
  }

  return handleResponse(name, resp, type, snapshotName);
}

/** Step untuk request yang gagal sebelum ada response (koneksi ditolak, timeout, ...) */
function emitFailedRequestStep({ type, name, snapshotName, method, url, headers, body, problem }) {
  const c = needCtx();
  // reg_* hanya berlaku untuk request berikutnya, berhasil atau tidak
  correlationRegistry.length = 0;
  webRegFindRegistry.length = 0;

  c.sendEvent("step", {
    seq: ++c.seq,
    type,
    name: substituteParams(name),
    snapshot: snapshotName || null,
    file: c.currentFile || "",
    line: c.currentLine || 0,
    iteration: c.currentIteration || 1,
    transaction: innermostTransaction(),
    request: { method, url, headers, bodyPreview: previewBody(body) },
    response: { status: 0, statusText: "", headers: {}, contentType: "", size: 0, bodyFile: "", truncated: false, redirects: [] },
    timing: { startMs: Math.max(0, Date.now() - (c.runStartMs || 0)), durationMs: 0 },
    checks: [],
    error: problem,
    params: drainParamChanges(c),
    vars: captureVars(c),
  });
}

/**
 * Ambil nilai correlation dari body. Kembalikan { value } atau { error } (regex tidak valid).
 * @param {{ regexp: string|null, regexpError?: string|null, compiledRe?: RegExp|null, lb: string, rb: string, ord: number }} rule
 * @param {string} bodyText
 */
function extractCorrelation(rule, bodyText) {
  const ordAll = rule.ord === "ALL";

  if (rule.regexp) {
    if (rule.regexpError) return { error: rule.regexpError };
    let regex = rule.compiledRe;
    if (!regex) {
      try { regex = new RegExp(rule.regexp, "g"); } catch (e) { return { error: `Invalid RegExp: ${e.message}` }; }
    }
    regex.lastIndex = 0;
    const targetOrd = ordAll ? Infinity : (rule.ord || 1);
    const targetGroup = rule.group || 1;
    const allMatches = [];
    let count = 0;
    let m;
    while ((m = regex.exec(bodyText)) !== null) {
      count++;
      const val = m.length > targetGroup ? m[targetGroup] : m[0];
      if (ordAll) { allMatches.push(val); }
      else if (count === targetOrd) return { value: val };
      if (m.index === regex.lastIndex) regex.lastIndex++;
    }
    if (ordAll) return allMatches.length > 0 ? { values: allMatches } : { value: null };
    return { value: null };
  }

  if (rule.lb && rule.rb) {
    const allMatches = [];
    let startIdx = 0;
    const targetOrd = ordAll ? Infinity : (rule.ord || 1);
    for (let i = 0; i < targetOrd; i++) {
      const lbIdx = bodyText.indexOf(rule.lb, startIdx);
      if (lbIdx === -1) break;
      startIdx = lbIdx + rule.lb.length;
      const rbIdx = bodyText.indexOf(rule.rb, startIdx);
      if (rbIdx === -1) break;
      const val = bodyText.substring(startIdx, rbIdx);
      if (ordAll) allMatches.push(val);
      else if (i === targetOrd - 1) return { value: val };
      startIdx = rbIdx + rule.rb.length;
    }
    if (ordAll) return allMatches.length > 0 ? { values: allMatches } : { value: null };
    return { value: null };
  }

  if (!rule.lb && !rule.rb) return { value: bodyText };

  return { value: null };
}

const JSON_SOURCE = "web_reg_save_param_json (JSONPath)";

/** Nilai JSON -> teks parameter (objek/array disimpan sebagai JSON ringkas) */
function jsonValueToParam(value) {
  return value !== null && typeof value === "object" ? JSON.stringify(value) : String(value);
}

/**
 * Evaluasi satu aturan web_reg_save_param_json terhadap response.
 * @param {{ name: string, query: string, segments: any[], selectAll: boolean, ordinal: number, notFoundIsError: boolean }} rule
 * @param {string[]} problems alasan step gagal (diisi bila NotFound=Error)
 */
/**
 * @param {string[]} problems  — soft failures (dihormati oleh continueOnError)
 * @param {string[]} hardProblems — hard failures (selalu stop, abaikan continueOnError)
 */
function applyJsonRule(rule, resp, bodyText, contentType, problems, hardProblems) {
  const { log, params } = needCtx();

  const notFound = (reason) => {
    const message = `web_reg_save_param_json "${rule.name}": ${reason}`;
    if (rule.notFoundIsError) hardProblems.push(message);
    else log("warn", message);
  };

  let document;
  try {
    document = JSON.parse(bodyText || decodeBody(resp.body, contentType));
  } catch {
    notFound("response body is not valid JSON");
    return;
  }

  const matches = queryJsonPath(document, rule.segments);

  if (rule.selectAll) {
    if (matches.length === 0) return notFound(`QueryString ${rule.query} not found`);
    const previous = Number(params.get(`${rule.name}_count`)) || 0;
    for (let i = 1; i <= previous; i++) params.delete(`${rule.name}_${i}`);
    matches.forEach((value, index) => params.set(`${rule.name}_${index + 1}`, jsonValueToParam(value), JSON_SOURCE));
    params.set(`${rule.name}_count`, String(matches.length), JSON_SOURCE);
    log("info", `JSON correlation: ${rule.name}_count = ${matches.length}`);
    return;
  }

  if (rule.ordinal > matches.length) {
    return notFound(`QueryString ${rule.query} not found${rule.ordinal > 1 ? ` (Ordinal=${rule.ordinal}, ${matches.length} match(es))` : ""}`);
  }
  const value = jsonValueToParam(matches[rule.ordinal - 1]);
  params.set(rule.name, value, JSON_SOURCE);
  log("info", `JSON correlation: ${rule.name} = "${value}"`);
}

/** Handle response: simpan body, correlation, web_reg_find, kirim event step, lalu nilai sukses/gagal */
async function handleResponse(stepName, resp, type, snapshotName) {
  const c = needCtx();
  const { log, params } = c;

  // Decode body (sesuai charset di Content-Type)
  const contentType = resp.contentType || "";
  const isText = contentType.includes("text/") || contentType.includes("json") || contentType.includes("xml");
  const bodyText = isText ? decodeBody(resp.body, contentType) : "";

  // Headers sebagai teks untuk Scope=ALL/HEADERS: "header-name: value\r\n"
  const headersText = Object.entries(resp.headers || {})
    .map(([k, v]) => `${k}: ${v}\r\n`)
    .join("");

  /** Pilih teks pencarian sesuai Scope */
  function scopeText(scope) {
    if (scope === "HEADERS") return headersText;
    if (scope === "ALL") return headersText + bodyText;
    return bodyText; // BODY (default)
  }

  /** Alasan step gagal (R6/R7) */
  const problems = [];
  /** Hard failures: selalu stop, abaikan continueOnError (misal: NotFound=Error di web_reg_save_param_json) */
  const hardProblems = [];
  lastHttpInfo = { status: resp.status, downloadSize: resp.size ?? 0, downloadTimeMs: Math.round(resp.durationMs || 0) };
  if (resp.status >= 400) {
    const httpProblem = `HTTP ${resp.status}${resp.statusText ? ` ${resp.statusText}` : ""}`;
    // web_set_rts_key("key=HttpErrorsAsWarnings", "Value=1"): error HTTP hanya warning, step tetap lanjut
    // Nilai awal dari Runtime Settings (default.cfg); web_set_rts_key menimpanya selama run
    const asWarnings = rtsKeys.has("httperrorsaswarnings") ? rtsKeys.get("httperrorsaswarnings") === "1" : c.runOptions?.httpErrorsAsWarnings === true;
    if (asWarnings) log("warn", `${type} "${stepName}": ${httpProblem} (HttpErrorsAsWarnings=1 -> warning)`);
    else problems.push(httpProblem);
  }

  // Process correlations: extract values and save to params
  try {
    for (const rule of correlationRegistry) {
      if (rule.kind === "json") {
        applyJsonRule(rule, resp, bodyText, contentType, problems, hardProblems);
        continue;
      }
      const result = extractCorrelation(rule, scopeText(rule.scope || "BODY"));
      const source = rule.regexp ? "web_reg_save_param (regexp)" : "web_reg_save_param (boundary)";
      if (result.error) {
        problems.push(`Correlation "${rule.name}": ${result.error}`);
      } else if (result.values) {
        for (let i = 0; i < result.values.length; i++) {
          params.set(`${rule.saveParam}_${i + 1}`, result.values[i], source);
        }
        params.set(`${rule.saveParam}_count`, String(result.values.length), source);
        log("info", `Correlation: ${rule.saveParam}_count = ${result.values.length} (Ord=ALL)`);
      } else if (result.value !== null) {
        params.set(rule.saveParam, result.value, source);
        log("info", `Correlation: ${rule.saveParam} = "${result.value}"`);
      } else {
        const message = `Correlation "${rule.name}" (save as ${rule.saveParam}) not found`;
        if (rule.notFound === "EMPTY") {
          params.set(rule.saveParam, "", "web_reg_save_param (NotFound=EMPTY)");
          log("warn", `${message}; NotFound=EMPTY -> saved as empty string`);
        } else if (rule.notFound === "WARNING") log("warn", message);
        else hardProblems.push(message);
      }
    }
  } catch (err) {
    log("error", `Correlation processing error: ${err.message}`);
    problems.push(`Correlation error: ${err.message}`);
  } finally {
    correlationRegistry.length = 0;
  }

  const resolvedStepName = substituteParams(stepName);

  // Process web_reg_find
  const checks = [];
  try {
    for (const rule of webRegFindRegistry) {
      const searchIn = scopeText(rule.scope || "ALL");
      const found = searchIn.includes(rule.text);
      // SaveCount: hitung kemunculan, simpan ke parameter, tidak gagal jika count=0
      if (rule.saveCount) {
        let count = 0;
        let pos = 0;
        while ((pos = searchIn.indexOf(rule.text, pos)) !== -1) { count += 1; pos += rule.text.length; }
        params.set(rule.saveCount, String(count), "web_reg_find (SaveCount)");
        checks.push({ type: "web_reg_find", text: rule.text, passed: true, saveCount: rule.saveCount, count });
        log("info", `web_reg_find: SaveCount=${rule.saveCount}=${count} Text="${rule.text}"`);
      } else {
        // Fail=Found: gagal jika DITEMUKAN; default (Fail=NotFound): gagal jika tidak ditemukan
        const matched = rule.failOnFound ? !found : found;
        const warnOnly = rule.notFound === "WARNING";
        const passed = matched || warnOnly;
        checks.push({ type: "web_reg_find", text: rule.text, passed, failOnFound: rule.failOnFound || false });
        const status = found ? "FOUND" : "NOT FOUND";
        log(matched ? "info" : warnOnly ? "warn" : "error", `web_reg_find: Text="${rule.text}" ${status}${rule.failOnFound ? " (Fail=Found)" : ""}`);
        if (!matched && !warnOnly) {
          hardProblems.push(rule.failOnFound
            ? `web_reg_find: text "${rule.text}" found (Fail=Found)`
            : `web_reg_find: text "${rule.text}" not found`);
        }
      }
    }
  } finally {
    webRegFindRegistry.length = 0;
  }

  // Runner yang memberi seq dan menulis body; lewat IPC hanya metadata
  const seq = ++c.seq;
  const saved = await saveStepBody(c.cacheDir, c.runId, seq, resp.body);
  const sent = resp.request || { method: "", url: "", headers: {} };
  const allProblems = [...problems, ...hardProblems];
  const error = allProblems.length > 0 ? allProblems.join("; ") : null;

  c.sendEvent("step", {
    seq,
    type,
    name: resolvedStepName,
    snapshot: snapshotName || null,
    file: c.currentFile || "",
    line: c.currentLine || 0,
    iteration: c.currentIteration || 1,
    transaction: innermostTransaction(),
    request: {
      method: sent.method,
      url: sent.url,
      headers: sent.headers,
      bodyPreview: previewBody(sent.body),
    },
    response: {
      status: resp.status,
      statusText: resp.statusText,
      headers: resp.headers,
      contentType,
      size: saved.size,
      bodyFile: saved.bodyFile,
      truncated: saved.truncated,
      redirects: resp.redirectChain || [],
    },
    timing: {
      startMs: Math.max(0, (resp.startedAt || Date.now()) - (c.runStartMs || 0)),
      durationMs: resp.durationMs || 0,
    },
    checks,
    error,
    params: drainParamChanges(c),
    vars: captureVars(c),
  });
  log("info", `${type} "${resolvedStepName}": ${resp.status} ${resp.statusText} (${resp.size} bytes)`);

  // Hard failures: selalu stop tanpa memandang continueOnError
  if (hardProblems.length > 0) {
    markTransactionsFailed();
    c.stepFailures = (c.stepFailures ?? 0) + 1;
    const msg = hardProblems.join("; ");
    log("error", `${type} "${resolvedStepName}" failed: ${msg} (NotFound=Error overrides continueOnError)`);
    throw new Error(`${type} "${resolvedStepName}": ${msg}`);
  }

  return error ? concludeFailure(type, resolvedStepName, error) : 0;
}

/**
 * web_convert_from_formatted — konversi teks ke parameter. Hanya `Extensions=Base64` yang didukung
 * (encode UTF-8 -> Base64; dipakai untuk `Authorization: Basic {param}`). Extension lain: warning, param tidak diisi.
 * Argumen: "FormattedData=...", "TargetParam=...", "Extensions=Base64", LAST
 */
export function web_convert_from_formatted(...args) {
  const { params, log } = needCtx();
  const opts = parseWebArgs(args);

  const target = opts.TargetParam;
  if (opts.FormattedData === undefined) return concludeFailure("web_convert_from_formatted", "", "attribute FormattedData is required");
  if (!target) return concludeFailure("web_convert_from_formatted", "", "attribute TargetParam is required");

  for (const key of Object.keys(opts)) {
    if (key !== "headers" && !["FormattedData", "TargetParam", "Extensions"].includes(key)) {
      log("warn", `web_convert_from_formatted: attribute ${key} ignored`);
    }
  }

  if (!/^base64$/i.test(opts.Extensions ?? "")) {
    log("warn", `web_convert_from_formatted: Extensions=${opts.Extensions ?? "(empty)"} is not supported yet (Base64 only); ${target} not set`);
    return 1;
  }

  const value = Buffer.from(substituteParams(opts.FormattedData), "utf8").toString("base64");
  params.set(target, value, "web_convert_from_formatted");
  log("info", `web_convert_from_formatted: ${target} = "${value}"`);
  return 0;
}

/**
 * web_concurrent_start / web_concurrent_end — penanda blok request paralel di VuGen.
 * Di sini no-op: request di antaranya tetap dijalankan BERURUTAN (tidak ada eksekusi paralel).
 */
export function web_concurrent_start(...args) {
  needCtx().log("debug", `web_concurrent_start(${args.length} argumen): no-op, request tetap berurutan`);
  return 0;
}

export function web_concurrent_end(...args) {
  needCtx().log("debug", `web_concurrent_end(${args.length} argumen): no-op`);
  return 0;
}

/** Timer functions — `lr_end_timer` mengembalikan DETIK (double) seperti LoadRunner */
const timerStore = new Map();
let nextTimerHandle = 1;

export function lr_start_timer() {
  const handle = nextTimerHandle++;
  timerStore.set(handle, performance.now());
  return handle;
}

export function lr_end_timer(handle) {
  const start = timerStore.get(handle);
  if (start === undefined) return 0;
  timerStore.delete(handle);
  return (performance.now() - start) / 1000;
}

/**
 * web_set_rts_key — override Run-Time Settings lewat script (fungsi LoadRunner yang tidak
 * terdokumentasi resmi). Argumen: "key=<Nama>", "Value=<nilai>", LAST.
 * Yang berefek di runtime ini: `HttpErrorsAsWarnings` (Value=1 -> response HTTP >= 400 dicatat
 * sebagai warning, tidak menggagalkan step/transaksi; Value=0 mengembalikan perilaku normal).
 * Key lain disimpan & dicatat di log tanpa efek.
 */
export function web_set_rts_key(...args) {
  const { log } = needCtx();
  const opts = parseWebArgs(args);
  const entries = Object.entries(opts);
  const find = (name) => entries.find(([k]) => k.toLowerCase() === name)?.[1];
  const key = find("key");
  const value = find("value");
  if (!key) return concludeFailure("web_set_rts_key", "", 'attribute "key=" is required');
  rtsKeys.set(String(key).trim().toLowerCase(), String(value ?? "").trim());
  const effective = String(key).trim().toLowerCase() === "httperrorsaswarnings";
  log("info", `web_set_rts_key: ${key} = ${value ?? ""}${effective ? "" : " (no effect in this runtime)"}`);
  return 0;
}

/** web_get_int_property — kode 1=status, 2/6=ukuran, 3=waktu (lihat HTTP_INFO_* di transpile.js) — properti response HTTP terakhir (status code, ukuran, waktu download) */
export function web_get_int_property(type) {
  switch (Number(type)) {
    case 1: return lastHttpInfo.status;
    case 2: case 6: return lastHttpInfo.downloadSize;
    case 3: return lastHttpInfo.downloadTimeMs;
    default: return 0;
  }
}

/** web_set_max_html_param_len — set max HTML parameter length */
export function web_set_max_html_param_len(len) {
  const { log } = needCtx();
  log("info", `web_set_max_html_param_len: ${len}`);
  return 0;
}

/** web_set_sockets_option — set socket options */
export function web_set_sockets_option(option, value) {
  const { log } = needCtx();
  log("info", `web_set_sockets_option: ${option} = ${value}`);
  return 0;
}

/** web_set_option — set web options (e.g. MaxRedirectionDepth) */
export function web_set_option(...args) {
  const { log, http } = needCtx();
  const name = args[0];
  const value = args[1];
  if (name === "MaxRedirectionDepth") {
    const depth = parseInt(value, 10);
    if (!isNaN(depth) && http) {
      // VuGen: 0 = jangan follow redirect (response 3xx dikembalikan apa adanya)
      http.maxRedirects = Math.max(0, depth);
    }
    log("info", `web_set_option: MaxRedirectionDepth = ${depth}`);
  } else {
    log("info", `web_set_option: ${name} = ${value} (no-op)`);
  }
  return 0;
}

/** web_reg_async_attributes — no-op (async request attribution tidak dipakai di runtime ini) */
export function web_reg_async_attributes() {
  const { log } = needCtx();
  log("info", "web_reg_async_attributes: no-op");
  return 0;
}

/** web_stop_async — no-op */
export function web_stop_async() {
  const { log } = needCtx();
  log("info", "web_stop_async: no-op");
  return 0;
}

/** Batas waktu eksekusi satu potongan JavaScript di web_js_run */
const JS_RUN_TIMEOUT_MS = 1000;

/**
 * web_js_run — jalankan JavaScript.
 * Argumen: "Code=<kode utama>", SOURCES, "Code=<definisi>"|"File=<nama.js>", ..., ENDITEM, LAST
 * Semua Code=/File= di blok SOURCES...ENDITEM dijalankan lebih dulu, lalu kode utama,
 * dalam satu context `node:vm` (timeout 1 detik). `LR.getParam/setParam` tersedia.
 * File= dicari relatif terhadap scriptDir (folder script aktif).
 */
export async function web_js_run(...args) {
  const { log, params, scriptDir } = needCtx();

  let mainCode = "";
  let resultParam = "";
  /** @type {Array<{type:"code"|"file", value:string}>} */
  const sourceItems = [];
  let inSources = false;
  for (const arg of args) {
    if (arg === "LAST") break;
    if (arg === "SOURCES") { inSources = true; continue; }
    if (arg === "ENDITEM") { inSources = false; continue; }
    if (typeof arg !== "string") continue;

    if (arg.startsWith("Code=")) {
      const code = arg.slice(5);
      if (inSources) sourceItems.push({ type: "code", value: code });
      else mainCode = code;
    } else if (arg.startsWith("File=") && inSources) {
      sourceItems.push({ type: "file", value: arg.slice(5) });
    } else if (arg.startsWith("ResultParam=")) {
      resultParam = arg.slice(12);
    }
  }

  // Muat semua File= dari scriptDir
  const sources = [];
  for (const item of sourceItems) {
    if (item.type === "code") {
      sources.push(item.value);
    } else {
      const filePath = path.join(scriptDir || ".", item.value);
      try {
        const code = await fs.readFile(filePath, "utf8");
        sources.push(code);
        log("debug", `web_js_run: loaded File=${item.value}`);
      } catch (err) {
        log("warn", `web_js_run: File=${item.value} can't be read: ${err.message}`);
      }
    }
  }

  log("info", `web_js_run: executing JS (${sources.length} source${sources.length === 1 ? "" : "s"})`);
  const context = vm.createContext({
    LR: {
      getParam: (name) => params.get(name) ?? "",
      setParam: (name, value) => params.set(name, String(value ?? ""), "web_js_run (LR.setParam)"),
    },
  });

  try {
    for (const code of sources) {
      if (code.trim() !== "") vm.runInContext(code, context, { timeout: JS_RUN_TIMEOUT_MS });
    }
    let result;
    if (mainCode.trim() !== "") {
      result = vm.runInContext(mainCode, context, { timeout: JS_RUN_TIMEOUT_MS });
    }
    if (resultParam && result !== undefined && result !== null) {
      const strVal = String(result);
      params.set(resultParam, strVal, "web_js_run (ResultParam)");
      log("info", `web_js_run: ResultParam ${resultParam} = "${strVal}"`);
    }
    return 0;
  } catch (error) {
    return concludeFailure("web_js_run", "", error.message);
  }
}

/** Placeholder for unsupported functions */
export function __unsupportedCall(name, file, line) {
  const { log } = needCtx();
  log("warn", `Unsupported function call: ${name} at ${file}:${line}`);
  return Promise.resolve(0);
}

export function __unsupported(raw, file, line) {
  const { log } = needCtx();
  log("warn", `Unsupported statement: ${raw} at ${file}:${line}`);
  return Promise.resolve(0);
}

export function __at(file, line, vars) {
  const c = needCtx();
  c.currentFile = file;
  c.currentLine = line;
  c.currentVars = typeof vars === "function" ? vars : null; // getter variabel C yang terlihat di baris ini (hanya baris penghasil step)
}

/** Header sekali pakai dibuang saat user baru; auto header (web_add_auto_header) tetap */
export function __resetHeaders() {
  nextHeaders.clear();
}

/** C standard library functions (subset for F6) */

export function strcmp(s1, s2) {
  const str1 = String(s1 ?? "");
  const str2 = String(s2 ?? "");
  if (str1 < str2) return -1;
  if (str1 > str2) return 1;
  return 0;
}

export function strstr(haystack, needle) {
  const str = String(haystack ?? "");
  const search = String(needle ?? "");
  if (search === "") return str; // C behavior: empty needle returns haystack
  const index = str.indexOf(search);
  return index >= 0 ? str.slice(index) : null;
}

export function sprintf(format, ...args) {
  return formatPrintf(format, args);
}

export function atoi(str) {
  const num = Number.parseInt(String(str ?? ""), 10);
  return Number.isNaN(num) ? 0 : num;
}

export function strcpy(dest, src) {
  // In JS, strings are immutable, but we can simulate by returning the source
  // For lr_save_string usage: lr_save_string(strcpy(buf, "value"), "param")
  return String(src ?? "");
}
