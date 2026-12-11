import { existsSync } from "node:fs";
import { join } from "node:path";
import { readFile, readdir, rm, stat, utimes, writeFile } from "node:fs/promises";

// Session adalah 24 hex digit pertama dari sha256 profile + path result (lihat cacheKey di
// lra-web-cache.js), jadi nilainya sudah dibatasi bentuknya. Polanya diperiksa di sini
// karena session datang dari query string dan langsung dipakai sebagai nama berkas: tanpa guard,
// `session=../../../../etc/foo` akan membaca berkas di luar folder cache.
const SESSION_KEY = /^[0-9a-f]{24}$/;
// Sama dengan CACHE_DIR di cache.js/errors.js: path.resolve(".loadrunner-cache") == relatif ke process.cwd().
const CACHE_DIR = join(process.cwd(), ".loadrunner-cache");

// Cache hanya boleh dibaca pemiliknya; admin boleh membaca semua. Satu cache bisa dimiliki beberapa
// profile (ZIP identik yang diupload orang berbeda). Metadata lama memakai field `profile` tunggal.
const ownersOf = (metadata) => metadata.owners ?? (metadata.profile != null ? [metadata.profile] : []);

export async function loadSessionMetadata(session, profile) {
  if (!SESSION_KEY.test(session ?? "")) throw new Error("Invalid session parameter.");
  let metadata;
  try {
    metadata = JSON.parse(await readFile(join(CACHE_DIR, `${session}.json`), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") throw new Error("This result cache no longer exists (an admin may have deleted it). Load the result again.", { cause: error });
    throw error;
  }
  if (profile !== "admin" && !ownersOf(metadata).includes(profile)) throw new Error("This session belongs to another profile.");
  touchCache(session);
  return metadata;
}

const TOUCH_INTERVAL_MS = 60 * 60 * 1000;
const lastTouched = new Map();

// mtime metadata = kapan cache terakhir dipakai, dasar pruneCaches(). Diperbarui paling sering
// sekali per jam per cache supaya tiap query dashboard tidak menulis ke disk.
function touchCache(key) {
  const now = Date.now();
  if (now - (lastTouched.get(key) ?? 0) < TOUCH_INTERVAL_MS) return;
  lastTouched.set(key, now);
  const time = new Date(now);
  utimes(join(CACHE_DIR, `${key}.json`), time, time).catch(() => {});
}

// Session wajib ada untuk semua endpoint dashboard/tabel, jadi pesan errornya dibedakan dari
// session yang salah bentuk.
export async function requireSession(url, profile) {
  const session = url.searchParams.get("session");
  if (!session) throw new Error("The session parameter is required.");
  return loadSessionMetadata(session, profile);
}

const sizeOf = (file) => stat(join(CACHE_DIR, file)).then((info) => info.size, () => 0);

// Daftar cache result semua profile, untuk panel admin.
export async function listCaches() {
  const names = await readdir(CACHE_DIR).catch(() => []);
  const keys = names.filter((name) => /^[0-9a-f]{24}\.json$/.test(name)).map((name) => name.slice(0, -5));
  const caches = await Promise.all(keys.map(async (key) => {
    const info = await stat(join(CACHE_DIR, `${key}.json`));
    const metadata = JSON.parse(await readFile(join(CACHE_DIR, `${key}.json`), "utf8"));
    const sizes = await Promise.all([`${key}.json`, `${key}.duckdb`, `${key}.duckdb.wal`].map(sizeOf));
    return {
      key,
      owners: ownersOf(metadata),
      label: metadata.label ?? metadata.result?.resultDir ?? "",
      bytes: sizes.reduce((sum, size) => sum + size, 0),
      modified: info.mtimeMs,
    };
  }));
  return caches.sort((a, b) => b.modified - a.modified);
}

// Antrean agar dua upload ZIP identik yang selesai bersamaan tidak saling menimpa daftar owners.
let ownerQueue = Promise.resolve();

// Tambahkan profile ke pemilik cache yang sudah ada. Mengembalikan metadata, atau null kalau cache
// (json + duckdb) belum ada sehingga pemanggil harus ingest.
export function addOwner(key, profile) {
  const task = ownerQueue.then(async () => {
    if (!SESSION_KEY.test(key) || !existsSync(join(CACHE_DIR, `${key}.duckdb`))) return null;
    const file = join(CACHE_DIR, `${key}.json`);
    let metadata;
    try {
      metadata = JSON.parse(await readFile(file, "utf8"));
    } catch {
      return null;
    }
    const owners = ownersOf(metadata);
    if (!owners.includes(profile)) {
      metadata.owners = [...owners, profile];
      delete metadata.profile;
      await writeFile(file, JSON.stringify(metadata), "utf8");
    }
    return metadata;
  });
  ownerQueue = task.catch(() => {});
  return task;
}

// .duckdb dihapus dulu: kalau file itu masih terkunci (Windows) error-nya naik dan metadata tetap
// ada, jadi cache tidak setengah terhapus.
export async function deleteCache(key) {
  if (!SESSION_KEY.test(key ?? "")) throw new Error("Invalid session parameter.");
  for (const name of [`${key}.duckdb`, `${key}.duckdb.wal`, `${key}.json`]) {
    await rm(join(CACHE_DIR, name), { force: true });
  }
}

/**
 * Hapus cache result yang lama tidak dipakai, lalu yang paling lama tidak dipakai bila total
 * ukuran melewati batas. Diatur lewat env:
 *   LR_WEB_CACHE_MAX_AGE_DAYS (default 30, 0 = tanpa batas umur)
 *   LR_WEB_CACHE_MAX_GB       (default 0 = tanpa batas ukuran)
 * Cache yang masih terkunci DuckDB (sedang dibuka) dilewati dan dicoba lagi lain kali.
 * @returns {Promise<string[]>} key cache yang terhapus
 */
export async function pruneCaches({
  maxAgeDays = Number(process.env.LR_WEB_CACHE_MAX_AGE_DAYS ?? 30),
  maxBytes = Number(process.env.LR_WEB_CACHE_MAX_GB ?? 0) * 1024 ** 3,
  now = Date.now(),
} = {}) {
  const caches = await listCaches().catch(() => []);
  const removed = [];
  const remove = async (cache) => {
    try {
      await deleteCache(cache.key);
      removed.push(cache.key);
      return true;
    } catch {
      return false;
    }
  };
  const kept = [];
  for (const cache of caches) {
    const expired = maxAgeDays > 0 && now - cache.modified > maxAgeDays * 24 * 60 * 60 * 1000;
    if (!(expired && (await remove(cache)))) kept.push(cache);
  }
  if (maxBytes > 0) {
    let total = kept.reduce((sum, cache) => sum + cache.bytes, 0);
    // listCaches mengurutkan terbaru dulu; hapus dari yang paling lama.
    for (const cache of [...kept].reverse()) {
      if (total <= maxBytes) break;
      if (await remove(cache)) total -= cache.bytes;
    }
  }
  return removed;
}

export function parseExtraNames(url) {
  const raw = url.searchParams.get("extraNames");
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((name) => typeof name === "string") : [];
  } catch {
    return [];
  }
}

// Filter Include/Exclude panel TPS/RPS: pola dipisah koma. null kalau kedua parameter tidak dikirim,
// supaya pemanggil lain tetap memakai filter prefix bawaan.
// Normalize filter: accept {include: "str", exclude: "str"} or {include: [...], exclude: [...]}
export function normalizeNameFilter(filter) {
  if (!filter) return null;
  const toArray = (val) => {
    if (!val) return [];
    if (Array.isArray(val)) return val.filter((v) => typeof v === "string");
    return String(val).split(",").map((v) => v.trim()).filter(Boolean);
  };
  return { include: toArray(filter.include), exclude: toArray(filter.exclude) };
}

export function parseNameFilter(url) {
  if (url.searchParams.has("names")) {
    try {
      const names = JSON.parse(url.searchParams.get("names"));
      if (Array.isArray(names)) return { include: [], exclude: [], names: names.filter((name) => typeof name === "string") };
    } catch {
      // Parameter rusak: lanjut ke filter include/exclude di bawah.
    }
  }
  if (!url.searchParams.has("include") && !url.searchParams.has("exclude")) return null;
  const list = (name) => (url.searchParams.get(name) ?? "").split(",").map((item) => item.trim()).filter(Boolean);
  return { include: list("include"), exclude: list("exclude") };
}
