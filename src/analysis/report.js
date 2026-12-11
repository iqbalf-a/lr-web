// src/analysis/report.js — laporan HTML satu file (tanpa internet): ringkasan, semua grafik
// sebagai gambar PNG tertanam, dan semua tabel seperti di Export XLSX. Bisa dibuka di browser
// mana pun, dilampirkan ke email, atau dicetak ke PDF (Ctrl+P).
// Author: Moh. Iqbal Firman Ardiansyah
import { escapeHtml } from "../shared/html.js";
import { collectTableSheets, exportBaseName } from "./export.js";
import { state } from "./state.js";

function formatCell(value, format) {
  if (value && typeof value === "object" && "value" in value) return formatCell(value.value, value.format);
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value !== "number") return String(value);
  if (!Number.isFinite(value)) return "-";
  if (format === "dec3") return value.toFixed(3);
  if (format === "dec2") return value.toFixed(2);
  if (format === "int") return Math.round(value).toLocaleString("en-US");
  return String(value);
}

const isNumeric = (value, format) => (value && typeof value === "object" ? typeof value.value === "number" : typeof value === "number" || ["int", "dec2", "dec3"].includes(format));

function tableHtml(sheet) {
  const head = sheet.columns.map((c) => `<th>${escapeHtml(c.header)}</th>`).join("");
  const body = sheet.rows.map((row) => `<tr>${row.map((value, i) => {
    const format = sheet.columns[i]?.format;
    return `<td${isNumeric(value, format) ? ' class="n"' : ""}>${escapeHtml(formatCell(value, format))}</td>`;
  }).join("")}</tr>`).join("");
  return `<table><thead><tr>${head}</tr></thead><tbody>${body || `<tr><td colspan="${sheet.columns.length}" class="empty">No rows.</td></tr>`}</tbody></table>`;
}

const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

const anchor = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const CSS = `
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #0e1116; color: #e6e9ef; font: 13px/1.5 "Segoe UI", system-ui, sans-serif;
         -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  main { max-width: 1440px; margin: 0 auto; padding: 32px 28px 64px; }
  h1 { margin: 0; font-size: 24px; }
  h2 { margin: 40px 0 12px; padding-bottom: 6px; border-bottom: 1px solid #2a313c; font-size: 17px; }
  h3 { margin: 24px 0 8px; font-size: 13px; color: #9aa4b2; text-transform: uppercase; letter-spacing: .06em; font-family: ui-monospace, Consolas, monospace; }
  .meta { margin-top: 4px; color: #9aa4b2; font-family: ui-monospace, Consolas, monospace; font-size: 12px; }
  nav { margin-top: 20px; columns: 3 220px; font-size: 12px; }
  nav a { display: block; color: #e0b44c; text-decoration: none; padding: 1px 0; }
  nav a:hover { text-decoration: underline; }
  img { display: block; max-width: 100%; height: auto; margin: 8px 0 20px; border: 1px solid #2a313c; border-radius: 3px; }
  .scroll { overflow-x: auto; border: 1px solid #2a313c; border-radius: 3px; }
  table { width: 100%; border-collapse: collapse; font-family: ui-monospace, Consolas, monospace; font-size: 12px; }
  th, td { padding: 5px 10px; border-bottom: 1px solid #222832; text-align: left; white-space: nowrap; }
  th { position: sticky; top: 0; background: #1a1f27; color: #9aa4b2; font-weight: 600; }
  tbody tr:nth-child(even) { background: #141820; }
  td.n { text-align: right; }
  td.empty { color: #6b7482; text-align: center; }
  footer { margin-top: 48px; color: #6b7482; font-size: 11px; }
  @media print { h2 { break-before: page; } img, table { break-inside: avoid; } th { position: static; } }
`;

/**
 * @param {{ charts: { page: string, pageLabel: string, blob: Blob }[] }} input
 * @returns {Promise<{ html: string, fileName: string, chartCount: number, tableCount: number }>}
 */
export async function buildHtmlReport({ charts }) {
  const sheets = collectTableSheets();
  const scenario = state.data?.result?.scenario ?? {};
  const title = scenario.sessionName || scenario.resultName || "LoadRunner result";
  const [overview, ...tables] = sheets[0]?.name === "Overview" ? sheets : [null, ...sheets];

  // Grafik dikelompokkan per halaman dashboard, urutannya sama dengan sidebar.
  const groups = new Map();
  for (const chart of charts) {
    if (!groups.has(chart.page)) groups.set(chart.page, { label: chart.pageLabel, images: [] });
    groups.get(chart.page).images.push(await blobToDataUrl(chart.blob));
  }

  const toc = [
    overview ? `<a href="#overview">Overview</a>` : "",
    ...[...groups.values()].map((g) => `<a href="#chart-${anchor(g.label)}">${escapeHtml(g.label)}</a>`),
    ...tables.map((t) => `<a href="#table-${anchor(t.name)}">${escapeHtml(t.name)} (table)</a>`),
  ].filter(Boolean).join("");

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} - LR Web report</title>
<style>${CSS}</style>
</head>
<body>
<main>
  <h1>${escapeHtml(title)}</h1>
  <div class="meta">${escapeHtml([scenario.runDate, state.data?.result?.resultDir].filter(Boolean).join(" · "))}</div>
  <nav>${toc}</nav>
  ${overview ? `<h2 id="overview">Overview</h2><div class="scroll">${tableHtml(overview)}</div>` : ""}
  ${groups.size ? `<h2>Charts</h2>${[...groups.values()].map((g) => `
    <h3 id="chart-${anchor(g.label)}">${escapeHtml(g.label)}</h3>
    ${g.images.map((src) => `<img src="${src}" alt="${escapeHtml(g.label)} chart">`).join("")}`).join("")}` : ""}
  ${tables.length ? `<h2>Tables</h2>${tables.map((t) => `
    <h3 id="table-${anchor(t.name)}">${escapeHtml(t.name)} <span style="text-transform:none">(${t.rows.length} rows)</span></h3>
    <div class="scroll">${tableHtml(t)}</div>`).join("")}` : ""}
  <footer>Generated by LR Web on ${escapeHtml(new Date().toLocaleString("en-GB"))}. Filters and granularity are the ones that were applied in the dashboard.</footer>
</main>
</body>
</html>`;
  return { html, fileName: `${exportBaseName()}.html`, chartCount: charts.length, tableCount: tables.length };
}
