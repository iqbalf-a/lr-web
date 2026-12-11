/**
 * Wrapper: lr-har-converter — Browser HAR (JSON string) → VuGen script C.
 * @param {string} input  JSON string of .har file
 * @param {{ bpName?: string, startStep?: number, includeTypes?: string[] }} options
 * @returns {{ output: string, log: string[] }}
 */
export function run(input, options = {}) {
  const BP_NAME = options.bpName || "BP000";
  const STEP_NUM = String(options.startStep ?? 1).padStart(2, "0");

  const DEFAULT_TYPES = ["document", "xhr", "fetch", "script", "stylesheet", "image", "font", "other"];
  const INCLUDE_TYPES = new Set(
    options.includeTypes?.length ? options.includeTypes : DEFAULT_TYPES
  );

  const SKIP_CACHED = false;

  const SKIP_HEADERS = new Set([
    "host", "content-length", "connection", "accept-encoding",
    "transfer-encoding", "upgrade-insecure-requests",
    "cookie", "user-agent", "accept", "accept-language",
  ]);

  const CUSTOM_HEADERS = new Set([
    "authorization", "x-csrf-token", "x-requested-with",
    "x-api-key", "x-auth-token",
  ]);

  function extractSlug(url) {
    let p = url.replace(/^https?:\/\/[^/]*/, "").split("?")[0];
    const segments = p.split("/").filter(Boolean);
    if (!segments.length) return "root";
    const raw = segments[segments.length - 1];
    let clean = raw.replace(/[^a-zA-Z0-9]/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "").toLowerCase();
    return (clean || "request").slice(0, 25);
  }

  function escapeC(str) {
    return str
      .replace(/\\/g, "\\\\").replace(/"/g, '\\"')
      .replace(/\r/g, "\\r").replace(/\n/g, "\\n").replace(/\t/g, "\\t");
  }

  function getContentType(response) {
    const ct = (response.headers || []).find(h => h.name.toLowerCase() === "content-type");
    return ct ? ct.value.split(";")[0].trim() : "text/html";
  }

  function getReferer(request) {
    const ref = (request.headers || []).find(h => h.name.toLowerCase() === "referer");
    return ref ? ref.value : null;
  }

  function getCustomHeaders(request) {
    return (request.headers || []).filter(h => CUSTOM_HEADERS.has(h.name.toLowerCase()));
  }

  function decodeFormValue(val) {
    try { return decodeURIComponent(String(val).replace(/\+/g, " ")); } catch { return val; }
  }

  function normalizeFormValue(val) {
    const trimmed = val.trim();
    if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) return val;
    try {
      const parsed = JSON.parse(trimmed);
      if (!Array.isArray(parsed)) return val;
      const hasObjects = parsed.some(item => item !== null && typeof item === "object");
      if (hasObjects) return val;
      return trimmed.replace(/"/g, "'");
    } catch { return val; }
  }

  // Firefox HAR files lack _resourceType; infer from content-type + URL
  function inferResourceType(entry) {
    const raw = entry._resourceType;
    if (raw && raw !== "other") return raw;
    const url = (entry.request.url || "").split("?")[0].toLowerCase();
    if (/\.(js|mjs)(\?|$)/.test(url)) return "script";
    if (/\.css(\?|$)/.test(url)) return "stylesheet";
    if (/\.(png|jpg|jpeg|gif|webp|svg|ico)(\?|$)/.test(url)) return "image";
    if (/\.(woff2?|ttf|otf|eot)(\?|$)/.test(url)) return "font";
    if (/\.(mp4|webm|mp3|ogg|wav)(\?|$)/.test(url)) return "media";
    if (/\.html?(\?|$)/.test(url)) return "document";
    const ct = ((entry.response.headers || []).find(h => h.name.toLowerCase() === "content-type")?.value || "").toLowerCase();
    if (ct.includes("text/html") || ct.includes("application/xhtml")) return "document";
    if (ct.includes("text/css")) return "stylesheet";
    if (ct.includes("javascript")) return "script";
    if (ct.startsWith("image/")) return "image";
    if (ct.includes("font/") || ct.includes("woff")) return "font";
    if (ct.includes("audio/") || ct.includes("video/")) return "media";
    if (ct.includes("application/json") || ct.includes("text/json") || ct.includes("application/xml") || ct.includes("text/xml")) return "fetch";
    if (entry.request.method !== "GET") return "fetch";
    return raw || "other";
  }

  function isStaticAsset(entry) {
    const type = inferResourceType(entry);
    if (type === "script" || type === "stylesheet" || type === "image" || type === "font") return true;
    const url = entry.request.url.split("?")[0].toLowerCase();
    return /\.(js|css|png|jpg|jpeg|gif|svg|woff|woff2|ttf|ico|map)$/.test(url);
  }

  function isJsonAsset(entry) {
    return entry.request.method === "GET" &&
      entry.request.url.split("?")[0].toLowerCase().endsWith(".json");
  }

  function isFormPost(request) {
    if (request.method !== "POST") return false;
    const enc = (request.postData?.mimeType || "").toLowerCase();
    return enc.includes("application/x-www-form-urlencoded") || enc === "";
  }

  function shouldSkipEntry(entry) {
    if (entry.request.method === "OPTIONS") return true;
    const s = entry.response.status;
    if (s === 301 || s === 302) return true;
    return false;
  }

  function getMode(contentType) {
    return contentType.includes("text/html") ? "HTML" : "HTTP";
  }

  function generateCustomHeaders(request) {
    const headers = getCustomHeaders(request);
    if (!headers.length) return [];
    return headers.map(h => `    web_add_header("${escapeC(h.name)}", "${escapeC(h.value)}");`);
  }

  function generateRequest(reqName, entry, snapshotNum, seqVar) {
    const { request, response } = entry;
    const lines = [];
    const isStatic = isStaticAsset(entry);
    const isJson = isJsonAsset(entry);
    const referer = getReferer(request);
    const contentType = getContentType(response);
    const mode = getMode(contentType);
    const snapshot = `"Snapshot=t${snapshotNum}.inf",`;

    // custom headers come before startTime (matches paste.c convention)
    if (!isStatic && !isJson) lines.push(...generateCustomHeaders(request));
    if (seqVar) lines.push(`    startTime = lr_start_timer();`);

    if (isJson) {
      // GET *.json — static resource, web_custom_request Resource=1 (matches paste.c convention)
      lines.push(`    web_custom_request("${reqName}",`);
      lines.push(`        "URL=${escapeC(request.url)}",`);
      lines.push(`        "Method=GET",`);
      lines.push(`        "Resource=1",`);
      if (referer) lines.push(`        "Referer=${escapeC(referer)}",`);
      lines.push(`        ${snapshot}`);
      lines.push(`        LAST);`);
    } else if (isStatic) {
      lines.push(`    web_url("${reqName}",`);
      lines.push(`        "URL=${escapeC(request.url)}",`);
      lines.push(`        "Resource=1",`);
      lines.push(`        "RecContentType=${contentType}",`);
      if (referer) lines.push(`        "Referer=${escapeC(referer)}",`);
      lines.push(`        ${snapshot}`);
      lines.push(`        LAST);`);
    } else if (request.method === "GET" && contentType.includes("text/html")) {
      lines.push(`    web_url("${reqName}",`);
      lines.push(`        "URL=${escapeC(request.url)}",`);
      lines.push(`        "Resource=0",`);
      lines.push(`        "RecContentType=${contentType}",`);
      if (referer) lines.push(`        "Referer=${escapeC(referer)}",`);
      lines.push(`        ${snapshot}`);
      lines.push(`        "Mode=${mode}",`);
      lines.push(`        LAST);`);
    } else if (request.postData && isFormPost(request)) {
      lines.push(`    web_submit_data("${reqName}",`);
      lines.push(`        "Action=${escapeC(request.url)}",`);
      lines.push(`        "Method=POST",`);
      lines.push(`        "RecContentType=${contentType}",`);
      if (referer) lines.push(`        "Referer=${escapeC(referer)}",`);
      lines.push(`        ${snapshot}`);
      lines.push(`        "Mode=${mode}",`);
      lines.push(`        ITEMDATA,`);
      const params = request.postData.params ?? [];
      if (params.length) {
        for (const p of params) {
          const name = escapeC(decodeFormValue(p.name));
          const val = escapeC(normalizeFormValue(decodeFormValue(p.value ?? "")));
          lines.push(`        "Name=${name}", "Value=${val}", ENDITEM,`);
        }
      } else {
        const raw = request.postData.text || "";
        for (const pair of raw.split("&")) {
          const eqIdx = pair.indexOf("=");
          const k = eqIdx === -1 ? pair : pair.slice(0, eqIdx);
          const v = eqIdx === -1 ? "" : pair.slice(eqIdx + 1);
          lines.push(`        "Name=${escapeC(decodeFormValue(k))}", "Value=${escapeC(normalizeFormValue(decodeFormValue(v)))}", ENDITEM,`);
        }
      }
      lines.push(`        LAST);`);
    } else {
      const enc = request.postData?.mimeType || null;
      const body = request.postData?.text || null;
      lines.push(`    web_custom_request("${reqName}",`);
      lines.push(`        "URL=${escapeC(request.url)}",`);
      lines.push(`        "Method=${request.method}",`);
      if (enc) lines.push(`        "EncType=${escapeC(enc)}",`);
      lines.push(`        "Resource=0",`);
      lines.push(`        "RecContentType=${contentType}",`);

      if (referer) lines.push(`        "Referer=${escapeC(referer)}",`);
      lines.push(`        ${snapshot}`);
      lines.push(`        "Mode=${mode}",`);
      if (body !== null) lines.push(`        "Body=${escapeC(body)}",`);
      lines.push(`        LAST);`);
    }
    if (seqVar) lines.push(`    ${seqVar} = compareDuration(${seqVar}, lr_end_timer(startTime));`);
    return lines.join("\n");
  }

  function convert(entries) {
    const filtered = entries.filter(e => {
      if (!INCLUDE_TYPES.has(inferResourceType(e))) return false;
      if (shouldSkipEntry(e)) return false;
      if (SKIP_CACHED) {
        const transfer = e.response._transferSize ?? -1;
        if (transfer === 0 || e.response.status === 304) return false;
      }
      return true;
    });

    const sorted = [...filtered].sort(
      (a, b) => new Date(a.startedDateTime) - new Date(b.startedDateTime)
    );

    const entryOriginalIdx = new Map(entries.map((e, i) => [e, i]));
    const previewEntries = [];

    const groups = [];
    let group = [];
    let groupEnd = 0;
    for (const entry of sorted) {
      const start = new Date(entry.startedDateTime).getTime();
      const end = start + (entry.time || 0);
      if (group.length === 0 || start < groupEnd) {
        group.push(entry); groupEnd = Math.max(groupEnd, end);
      } else {
        groups.push(group); group = [entry]; groupEnd = end;
      }
    }
    if (group.length) groups.push(group);

    const addSeqTiming = options.addSeqTiming !== false; // default true
    const out = [];
    out.push(`Action()`);
    out.push(`{`);

    let seq = 1;
    let snapshotNum = 1;
    let seqNum = 0;

    for (const grp of groups) {
      // seq increments only when group contains a primary (non-static, non-json) request
      const hasPrimary = grp.some(e => !isStaticAsset(e) && !isJsonAsset(e));
      if (hasPrimary) seqNum++;
      const seqVar = addSeqTiming ? `seq${seqNum || 1}` : null;

      const isConcurrent = grp.length > 1;
      if (isConcurrent) { out.push(`    // web_concurrent_start(NULL);`); out.push(``); }
      for (const entry of grp) {
        const seqStr = String(seq).padStart(2, "0");
        const slug = extractSlug(entry.request.url);
        const reqName = `RPS_${BP_NAME}_${STEP_NUM}_${seqStr}_${slug}`;
        out.push(generateRequest(reqName, entry, snapshotNum, seqVar));
        out.push(``);
        if (!isStaticAsset(entry)) snapshotNum++;
        previewEntries.push({
          idx: entryOriginalIdx.get(entry) ?? -1,
          name: reqName,
          method: entry.request.method,
          url: entry.request.url,
          status: entry.response.status,
          timing: Math.round(entry.time || 0),
          type: inferResourceType(entry),
        });
        seq++;
      }
      if (isConcurrent) { out.push(`    // web_concurrent_end(NULL);`); out.push(``); }
    }

    out.push(`    return 0;`);
    out.push(`}`);
    return { output: out.join("\n"), count: filtered.length, previewEntries };
  }

  let har;
  try { har = JSON.parse(input); }
  catch (e) { return { output: "", log: [`ERROR: input bukan JSON valid — ${e.message}`] }; }

  const entries = har?.log?.entries ?? [];
  if (!entries.length) return { output: "", log: ["ERROR: tidak ada entries di dalam HAR."] };

  const { output, count, previewEntries } = convert(entries);
  return { output, log: [`BP: ${BP_NAME}`, `Step: ${STEP_NUM}`, `Entries diproses: ${count} dari ${entries.length}`], entries: previewEntries };
}
