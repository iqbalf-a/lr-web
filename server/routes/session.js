/**
 * server/routes/session.js — Session (pilih profile) + manajemen profile (admin only).
 *
 * Routes:
 *   GET    /api/session           — profile aktif atau null (tidak butuh auth)
 *   POST   /api/session           — login sebagai profile (tidak butuh auth)
 *   DELETE /api/session           — logout
 *   GET    /api/profiles          — daftar profile (tidak butuh auth)
 *   POST   /api/profiles          — tambah profile (admin only)
 *   DELETE /api/profiles/:name    — hapus profile (admin only)
 *   GET    /api/admin/caches      — daftar cache result Analysis semua profile (admin only)
 *   GET    /api/admin/caches/:key — buka cache result milik siapa pun (admin only)
 *   DELETE /api/admin/caches/:key — hapus cache result (admin only)
 */

import { readJsonBody, sendError, sendJson } from "../http-utils.js";
import { listProfiles, profileExists, saveProfiles, validateProfileName } from "../profiles/store.js";
import { deleteCache, listCaches, loadSessionMetadata } from "../analysis/api-helpers.js";

/** Satu cookie untuk VuGen dan Analysis (dulu `vugen-profile` dan `lra-profile`). */
const COOKIE = "lr-web-profile";

/** Baca nama profile dari cookie `lr-web-profile`. */
export function getProfileFromCookie(req) {
  const raw = req.headers.cookie ?? "";
  const match = raw.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

function setCookie(res, profile) {
  res.setHeader("Set-Cookie", `${COOKIE}=${encodeURIComponent(profile)}; Path=/; HttpOnly; SameSite=Strict`);
}

function clearCookie(res) {
  res.setHeader("Set-Cookie", `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`);
}

export async function handleSessionGet(req, res) {
  const profile = getProfileFromCookie(req);
  const valid = profile ? await profileExists(profile) : false;
  sendJson(res, 200, { profile: valid ? profile : null });
}

export async function handleSessionPost(req, res) {
  const body = await readJsonBody(req);
  const name = typeof body?.profile === "string" ? body.profile.trim() : "";
  if (!name) return sendError(res, 400, "Field 'profile' is required");
  if (!(await profileExists(name))) return sendError(res, 404, `Profile "${name}" not found`);
  setCookie(res, name);
  sendJson(res, 200, { profile: name });
}

export async function handleSessionDelete(_req, res) {
  clearCookie(res);
  sendJson(res, 200, { ok: true });
}

export async function handleProfilesGet(_req, res) {
  sendJson(res, 200, { profiles: await listProfiles() });
}

export async function handleProfilesPost(req, res) {
  if (req.profile !== "admin") return sendError(res, 403, "Only admin can add profiles");
  const body = await readJsonBody(req);
  const name = typeof body?.name === "string" ? body.name.trim().toLowerCase() : "";
  const err = validateProfileName(name);
  if (err) return sendError(res, 400, err);
  const profiles = await listProfiles();
  if (profiles.includes(name)) return sendError(res, 409, `Profile "${name}" already exists`);
  await saveProfiles([...profiles, name].sort());
  sendJson(res, 201, { profile: name });
}

export async function handleProfilesDelete(req, res, _url, { name }) {
  if (req.profile !== "admin") return sendError(res, 403, "Only admin can delete profiles");
  const profiles = await listProfiles();
  if (!profiles.includes(name)) return sendError(res, 404, `Profile "${name}" not found`);
  await saveProfiles(profiles.filter((p) => p !== name));
  sendJson(res, 200, { ok: true });
}

export async function handleAdminCachesGet(req, res) {
  if (req.profile !== "admin") return sendError(res, 403, "Hanya admin yang boleh mengelola cache.");
  sendJson(res, 200, { caches: await listCaches() });
}

export async function handleAdminCacheGet(req, res, _url, { key }) {
  if (req.profile !== "admin") return sendError(res, 403, "Hanya admin yang boleh mengelola cache.");
  try {
    const metadata = await loadSessionMetadata(key, "admin");
    sendJson(res, 200, { session: key, result: metadata.result, cache: { rowCount: metadata.rowCount } });
  } catch (error) {
    sendError(res, 404, error instanceof Error ? error.message : String(error));
  }
}

export async function handleAdminCacheDelete(req, res, _url, { key }) {
  if (req.profile !== "admin") return sendError(res, 403, "Hanya admin yang boleh mengelola cache.");
  await deleteCache(key);
  sendJson(res, 200, { ok: true });
}
