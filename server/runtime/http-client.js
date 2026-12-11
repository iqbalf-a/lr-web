/**
 * HTTP Client untuk runtime VuGen.
 *
 * Menggunakan undici + tough-cookie.
 * - Redirect manual (catat tiap hop)
 * - Timeout per request
 * - Opsi insecureTLS
 * - Cookie jar per virtual user (dibersihkan saat newUserEachIteration)
 *
 * @module http-client
 */

import { performance } from "node:perf_hooks";

import { request, Agent } from "undici";
import { CookieJar } from "tough-cookie";

/**
 * @typedef {Object} HttpClientOptions
 * @property {number} [timeoutMs=60000]
 * @property {number} [connectTimeoutMs=10000]
 * @property {number} [receiveTimeoutMs] timeout menunggu header/body response (0/kosong = default undici)
 * @property {number} [keepAliveTimeoutMs] lama koneksi idle dipertahankan (0/kosong = default undici)
 * @property {boolean} [insecureTLS=false]
 * @property {boolean} [followRedirects=false] // manual redirect, default false
 * @property {number} [maxRedirects=10]
 * @property {(level: string, msg: string) => void} [debugCallback]
 */

/**
 * @typedef {Object} RequestOptions
 * @property {string} method
 * @property {string} url
 * @property {Record<string, string>} [headers={}]
 * @property {string|Buffer} [body]
 * @property {boolean} [followRedirects=false]
 * @property {number} [maxRedirects=10]
 * @property {number} [timeoutMs] // override timeout per request
 */

/**
 * @typedef {Object} ResponseInfo
 * @property {number} status
 * @property {string} statusText
 * @property {Record<string, string>} headers
 * @property {string} contentType
 * @property {number} size
 * @property {Buffer} body
 * @property {Object[]} redirectChain - [{ url, status, headers }]
 * @property {number} durationMs - total waktu request (termasuk redirect), milidetik
 * @property {number} startedAt - epoch ms request pertama dikirim
 * @property {{ method: string, url: string, headers: Record<string, string>, body?: string|Buffer }} request - request asli (hop pertama, header sudah termasuk Cookie)
 */

/**
 * Jar baru. `DOMAIN=<IP>` (umum di web_add_cookie script KOPRA) ditolak tough-cookie sebagai
 * "public suffix"; untuk load test proteksi itu dimatikan.
 */
function newCookieJar() {
  return new CookieJar(undefined, { rejectPublicSuffixes: false });
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export class HttpClient {
  /**
   * @param {HttpClientOptions} options
   */
  constructor(options = {}) {
    this.timeoutMs = options.timeoutMs ?? 60000;
    this.connectTimeoutMs = options.connectTimeoutMs ?? 10000;
    this.receiveTimeoutMs = options.receiveTimeoutMs || 0;
    this.keepAliveTimeoutMs = options.keepAliveTimeoutMs || 0;
    this.insecureTLS = options.insecureTLS ?? false;
    this.debugCallback = options.debugCallback ?? null;
    this.defaultFollowRedirects = options.followRedirects ?? false;
    this.maxRedirects = options.maxRedirects ?? 10;

    // Opsi koneksi/TLS undici ada di `connect` (bukan `tls` / `connectTimeout` per request).
    /** @type {Agent} */
    this.agent = new Agent({
      connections: 10,
      ...(this.receiveTimeoutMs > 0 ? { headersTimeout: this.receiveTimeoutMs, bodyTimeout: this.receiveTimeoutMs } : {}),
      ...(this.keepAliveTimeoutMs > 0 ? { keepAliveTimeout: this.keepAliveTimeoutMs, keepAliveMaxTimeout: this.keepAliveTimeoutMs } : {}),
      connect: {
        timeout: this.connectTimeoutMs,
        ...(this.insecureTLS ? { rejectUnauthorized: false } : {}),
      },
    });

    /** @type {CookieJar} */
    this.cookieJar = newCookieJar();

    /** URL request terakhir; konteks default `web_add_cookie` */
    this.lastUrl = "";

    /** @type {{ username: string, password: string } | null} */
    this.credentials = null;
  }

  setCredentials(username, password) {
    this.credentials = username ? { username, password } : null;
  }

  /** Hapus semua cookie (user baru / web_cleanup_cookies) */
  clearCookies() {
    this.cookieJar = newCookieJar();
  }

  /**
   * Tambah cookie ala `web_add_cookie`.
   *
   * @param {string} cookieString - mis. "name=value; Domain=example.com; Path=/; Secure"
   * @param {string} url - URL konteks cookie
   * @returns {Promise<{ ok: boolean, error?: string }>} ok=false bila cookie ditolak
   */
  async addCookie(cookieString, url) {
    try {
      await this.cookieJar.setCookie(cookieString, new URL(url).href);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  /**
   * Eksekusi request HTTP dengan redirect manual (tiap hop dicatat).
   *
   * @param {RequestOptions} opts
   * @returns {Promise<ResponseInfo>}
   */
  async doRequest(opts) {
    const { method, url, headers = {}, body, followRedirects = this.defaultFollowRedirects, maxRedirects = this.maxRedirects } = opts;
    const timeoutMs = opts.timeoutMs ?? this.timeoutMs;

    this.lastUrl = url;

    const startedAt = Date.now();
    const startedPerf = performance.now();
    const redirectChain = [];
    let currentUrl = url;
    let currentMethod = method;
    let currentBody = body;
    const currentHeaders = { ...headers };
    if (this.credentials && !currentHeaders.Authorization) {
      currentHeaders.Authorization = "Basic " + Buffer.from(`${this.credentials.username}:${this.credentials.password}`).toString("base64");
    }
    let redirectCount = 0;
    /** @type {ResponseInfo["request"]|null} */
    let sentRequest = null;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try { // outer try for total timeout cleanup

    for (;;) {
      const cookieHeader = await this.cookieJar.getCookieString(new URL(currentUrl).href);
      if (cookieHeader) currentHeaders.Cookie = cookieHeader;

      if (!sentRequest) {
        sentRequest = { method: currentMethod, url: currentUrl, headers: { ...currentHeaders }, body: currentBody };
      }
      const cookieNames = (currentHeaders.Cookie || "").split(";").map((c) => c.split("=")[0].trim()).filter(Boolean).join(",");
      this.debugCallback?.("info", `[http-client] ${currentMethod} ${currentUrl} cookies=[${cookieNames}]`);

        const response = await request(currentUrl, {
          method: currentMethod,
          headers: currentHeaders,
          body: currentBody,
          dispatcher: this.agent,
          signal: controller.signal,
        });
        const bodyBuffer = Buffer.from(await response.body.arrayBuffer());

        this.debugCallback?.("info", `[http-client] ${currentMethod} ${currentUrl} -> ${response.statusCode} (${bodyBuffer.length} bytes)`);

        // Simpan cookie dari response
        const setCookie = response.headers["set-cookie"];
        if (setCookie) {
          for (const cookie of Array.isArray(setCookie) ? setCookie : [setCookie]) {
            await this._storeSetCookie(cookie, currentUrl);
          }
        }

        const location = response.headers.location;
        if (REDIRECT_STATUSES.has(response.statusCode) && location && followRedirects && redirectCount < maxRedirects) {
          redirectChain.push({ url: currentUrl, status: response.statusCode, headers: this._normalizeHeaders(response.headers), requestCookie: currentHeaders.Cookie || "" });
          redirectCount++;
          currentUrl = new URL(location, currentUrl).href;

          // 301/302/303: ubah ke GET dan buang body (perilaku browser); 307/308 mempertahankan method & body
          if ([301, 302, 303].includes(response.statusCode)) {
            currentMethod = "GET";
            currentBody = undefined;
            for (const name of Object.keys(currentHeaders)) {
              if (["content-length", "content-type"].includes(name.toLowerCase())) delete currentHeaders[name];
            }
          }
          continue;
        }

        return {
          status: response.statusCode,
          statusText: response.statusMessage || "",
          headers: this._normalizeHeaders(response.headers),
          contentType: response.headers["content-type"] || "",
          size: bodyBuffer.length,
          body: bodyBuffer,
          redirectChain,
          durationMs: Math.round((performance.now() - startedPerf) * 100) / 100,
          startedAt,
          request: sentRequest,
        };
    }

    } catch (error) {
      this.debugCallback?.("error", `[http-client] ${currentMethod} ${currentUrl} failed: ${error.message}`);
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /**
   * Simpan Set-Cookie. Domain= yang tidak cocok dengan host (mis. server di IP mengirim Domain=.bank.co.id)
   * ditolak tough-cookie sehingga sesi hilang diam-diam (berujung 440); coba ulang sebagai host-only cookie.
   */
  async _storeSetCookie(cookie, url) {
    const href = new URL(url).href;
    // tough-cookie tidak mengirim cookie Secure lewat http, VuGen tetap mengirim (server KOPRA di http menandai sesi Secure)
    if (href.startsWith("http:")) cookie = cookie.replace(/;\s*secure\s*(?=;|$)/i, "");
    try {
      await this.cookieJar.setCookie(cookie, href);
    } catch (error) {
      try {
        await this.cookieJar.setCookie(cookie.replace(/;\s*domain\s*=[^;]*/i, ""), href);
        this.debugCallback?.("warn", `[http-client] Set-Cookie Domain tidak cocok dengan host, disimpan sebagai host-only: ${cookie.split(";")[0]}`);
      } catch {
        this.debugCallback?.("warn", `[http-client] Set-Cookie ditolak (${error.message}): ${cookie}`);
      }
    }
  }

  /**
   * Normalize headers to Record<string, string>
   * @param {Record<string, string|string[]>} headers
   * @returns {Record<string, string>}
   */
  _normalizeHeaders(headers) {
    const result = {};
    for (const [key, value] of Object.entries(headers)) {
      result[key.toLowerCase()] = Array.isArray(value) ? value.join(", ") : value;
    }
    return result;
  }

  /** Tutup koneksi agent (maks 5 detik) */
  async close() {
    try {
      await Promise.race([
        this.agent.close(),
        new Promise((_, reject) => setTimeout(() => reject(new Error("close timeout")), 5000)),
      ]);
    } catch (error) {
      // Agent mungkin sudah tertutup / masih ada request tertunda
      this.debugCallback?.("debug", `[http-client] close warning: ${error.message}`);
    }
  }
}
