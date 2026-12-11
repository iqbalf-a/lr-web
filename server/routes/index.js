/**
 * Dispatch route /api tanpa Express (gaya Connect: `handler(req, res, url)`).
 *
 * Karena Vite/Connect sudah membuang prefix `/api`, sekaligus supaya router bisa
 * dites langsung tanpa Vite, path dinormalisasi: `/api/file` maupun `/file`
 * sama-sama cocok.
 *
 * @typedef {import("../http-utils.js").IncomingMessage} IncomingMessage
 * @typedef {import("../http-utils.js").ServerResponse} ServerResponse
 * @typedef {Record<string, string>} RouteParams - hasil match `:nama` di path
 * @typedef {{ methods: string[], path: string, handler: (req: IncomingMessage, res: ServerResponse, url: URL, params: RouteParams) => unknown }} ApiRoute
 */

import { requestUrl, sendError, sendJson } from "../http-utils.js";
import { getFile, putFile } from "./file.js";
import {
  getLibraryChannels, getLibraryScripts, handleProjectsDelete, handleProjectsGet, handleProjectsPut,
} from "./library.js";
import { putParameter, postParameter, deleteParameterHandler } from "./parameter.js";
import { getProject } from "./project.js";
import { putRuntimeSettings } from "./runtimeSettings.js";
import { handleRunEvents, handleRunGet, handleRunPost, handleRunResume, handleRunStepBody, handleRunStop } from "./run.js";
import { handleToolsPost } from "./tools.js";
import { handleActionPost, handleActionRename, handleActionOrder } from "./action.js";
import {
  getProfileFromCookie,
  handleSessionGet, handleSessionPost, handleSessionDelete,
  handleProfilesGet, handleProfilesPost, handleProfilesDelete,
  handleAdminCachesGet, handleAdminCacheGet, handleAdminCacheDelete,
} from "./session.js";
import { handleAnalysisRoute } from "./analysis.js";
import { handleAdminRunStop, handleAdminStatus } from "./admin.js";
import { handleLoadRoute, handleProgressRoute, handleUploadRoute } from "./upload.js";

/** Path yang tidak membutuhkan session aktif */
const PUBLIC_PATHS = new Set(["/health", "/session", "/profiles"]);

/** @type {ApiRoute[]} */
const routes = [
  {
    methods: ["GET"],
    path: "/health",
    handler(_req, res) {
      sendJson(res, 200, { ok: true });
    },
  },
  { methods: ["GET", "POST", "DELETE"], path: "/session", handler(req, res) {
    if (req.method === "POST") return handleSessionPost(req, res);
    if (req.method === "DELETE") return handleSessionDelete(req, res);
    return handleSessionGet(req, res);
  }},
  { methods: ["GET"], path: "/profiles", handler: handleProfilesGet },
  { methods: ["POST"], path: "/profiles", handler: handleProfilesPost },
  { methods: ["DELETE"], path: "/profiles/:name", handler: handleProfilesDelete },
  { methods: ["GET"], path: "/project", handler: getProject },
  { methods: ["GET"], path: "/projects", handler: handleProjectsGet },
  { methods: ["PUT"], path: "/projects", handler: handleProjectsPut },
  { methods: ["DELETE"], path: "/projects", handler: handleProjectsDelete },
  {
    methods: ["GET"],
    path: "/library",
    handler(req, res, url) {
      return url.searchParams.has("channel") ? getLibraryScripts(req, res, url) : getLibraryChannels(req, res, url);
    },
  },
  { methods: ["GET"], path: "/file", handler: getFile },
  { methods: ["PUT"], path: "/file", handler: putFile },
  { methods: ["PUT"], path: "/parameter", handler: putParameter },
  { methods: ["POST"], path: "/parameter", handler: postParameter },
  { methods: ["DELETE"], path: "/parameter", handler: deleteParameterHandler },
  { methods: ["PUT"], path: "/runtime-settings", handler: putRuntimeSettings },
  { methods: ["POST"], path: "/tools", handler: handleToolsPost },
  { methods: ["POST"], path: "/action", handler: handleActionPost },
  { methods: ["PUT"], path: "/action/rename", handler: handleActionRename },
  { methods: ["PUT"], path: "/action/order", handler: handleActionOrder },
  { methods: ["POST"], path: "/run", handler: handleRunPost },
  { methods: ["GET"], path: "/run/:id/events", handler: handleRunEvents },
  { methods: ["POST"], path: "/run/:id/stop", handler: handleRunStop },
  { methods: ["POST"], path: "/run/:id/resume", handler: handleRunResume },
  { methods: ["GET"], path: "/run/:id", handler: handleRunGet },
  { methods: ["GET"], path: "/run/:id/step/:seq/body", handler: handleRunStepBody },

  // ── Analysis (asal: lra-web) ───────────────────────────────────────────────
  { methods: ["GET"], path: "/admin/status", handler: handleAdminStatus },
  { methods: ["POST"], path: "/admin/runs/:id/stop", handler: handleAdminRunStop },
  { methods: ["GET"], path: "/admin/caches", handler: handleAdminCachesGet },
  { methods: ["GET"], path: "/admin/caches/:key", handler: handleAdminCacheGet },
  { methods: ["DELETE"], path: "/admin/caches/:key", handler: handleAdminCacheDelete },
  { methods: ["GET"], path: "/progress", handler: handleProgressRoute },
  { methods: ["POST"], path: "/upload", handler: handleUploadRoute },
  { methods: ["GET"], path: "/load", handler: handleLoadRoute },
  { methods: ["GET"], path: "/dashboard", handler: handleAnalysisRoute("dashboard") },
  { methods: ["GET", "POST"], path: "/transactions", handler: handleAnalysisRoute("transactions") },
  { methods: ["GET"], path: "/tps-summary", handler: handleAnalysisRoute("tps-summary") },
  { methods: ["GET"], path: "/tps-detail-summary", handler: handleAnalysisRoute("tps-detail-summary") },
  { methods: ["GET"], path: "/tps-detail-series", handler: handleAnalysisRoute("tps-detail-series") },
  { methods: ["GET"], path: "/tps-overall", handler: handleAnalysisRoute("tps-overall") },
  { methods: ["GET"], path: "/tps-series", handler: handleAnalysisRoute("tps-series") },
  { methods: ["GET"], path: "/response-time-series", handler: handleAnalysisRoute("response-time-series") },
  { methods: ["GET"], path: "/errors", handler: handleAnalysisRoute("errors") },
];

function normalizePath(pathname) {
  if (pathname === "/api") return "/";
  if (pathname.startsWith("/api/")) return pathname.slice("/api".length);
  return pathname;
}

/**
 * Cocokkan pathname dengan pola route (`:nama` = satu segmen).
 *
 * @param {string} pathname
 * @param {string} routePath
 * @returns {RouteParams|null} params bila cocok, null bila tidak
 */
function matchRoute(pathname, routePath) {
  const names = [];
  const pattern = routePath.replace(/:([A-Za-z]+)/g, (_, name) => {
    names.push(name);
    return "([^/]+)";
  });
  const match = new RegExp(`^${pattern}$`).exec(pathname);
  if (!match) return null;

  /** @type {RouteParams} */
  const params = {};
  names.forEach((name, index) => {
    try {
      params[name] = decodeURIComponent(match[index + 1]);
    } catch {
      params[name] = match[index + 1];
    }
  });
  return params;
}

function statusOf(error) {
  const status = /** @type {{ status?: unknown }} */ (error)?.status;
  return Number.isInteger(status) && status >= 400 && status <= 599 ? status : 500;
}

export function apiRouter(req, res) {
  const url = requestUrl(req);
  const pathname = normalizePath(url.pathname);
  const method = req.method ?? "GET";

  // Baca profile dari cookie; skip auth saat test (VITEST) atau LR_WEB_NO_AUTH / VUGEN_NO_AUTH
  req.profile = getProfileFromCookie(req);
  const skipAuth = process.env.VITEST || process.env.LR_WEB_NO_AUTH === "1" || process.env.VUGEN_NO_AUTH === "1";
  if (!skipAuth && !PUBLIC_PATHS.has(pathname) && !req.profile) {
    sendError(res, 401, "Session not found. Select a profile to continue.");
    return;
  }

  // Semua route yang cocok dengan path (method dicek setelahnya untuk 405)
  const forPath = routes
    .map((route) => ({ route, params: matchRoute(pathname, route.path) }))
    .filter((entry) => entry.params !== null);
  if (forPath.length === 0) {
    sendError(res, 404, `Route not found: ${method} ${pathname}.`);
    return;
  }

  const matched = forPath.find((entry) => entry.route.methods.includes(method));
  if (!matched) {
    sendError(res, 405, `Method ${method} not supported for ${pathname}.`);
    return;
  }

  Promise.resolve()
    .then(() => matched.route.handler(req, res, url, matched.params))
    .catch((error) => {
      const status = statusOf(error);
      if (status >= 500) console.error(`[api] ${method} ${pathname} failed:`, error);
      if (res.headersSent) {
        res.end();
        return;
      }
      sendError(res, status, error instanceof Error ? error.message : String(error));
    });
}
