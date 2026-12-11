/**
 * Pembatasan scope: tool hanya mendukung script Kopra.
 *
 * Author: Moh. Iqbal Firman Ardiansyah (tidak ditampilkan di UI)
 */

import { promises as fs } from "node:fs";
import path from "node:path";

import { HttpError } from "./paths.js";
import { MAX_SCAN_BYTES } from "./structure.js";

const KEYWORDS = ["kopra", "mcm", "scm", "mgt", "ecohub", "partnership", "subsidi"];

const hasKeyword = (text) => {
  const lower = text.toLowerCase();
  return KEYWORDS.some((keyword) => lower.includes(keyword));
};

/**
 * Lolos bila nama folder, nama/path file, atau isi file (nama BP, transaksi, API, dll.)
 * mengandung salah satu keyword. Selain itu 403.
 *
 * @param {string} scriptDir
 * @param {Array<{ path: string, size: number }>} files
 */
export async function assertKopraScript(scriptDir, files) {
  if (hasKeyword(path.basename(scriptDir)) || files.some((file) => hasKeyword(file.path))) return;

  for (const file of files) {
    // shortcut: file > MAX_SCAN_BYTES dilewati, naikkan batas bila keyword hanya ada di file sebesar itu.
    if (file.size > MAX_SCAN_BYTES) continue;
    try {
      if (hasKeyword(await fs.readFile(path.join(scriptDir, file.path), "latin1"))) return;
    } catch {
      // File tak terbaca: dilewati.
    }
  }
  throw new HttpError(403, "Tools only support Kopra scripts (no kopra/mcm/scm/mgt/ecohub/partnership/subsidi found in this script).");
}
