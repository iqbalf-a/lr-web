// server/load-env.js — baca .env di folder kerja untuk server.js, sama seperti dev server (Vite
// loadEnv). Diimpor paling awal di server.js: beberapa modul membaca env saat diimpor
// (batas upload, memori DuckDB). Env yang sudah diset di shell / service tetap menang.
// Tanpa file .env server tetap jalan.
try {
  process.loadEnvFile();
} catch (error) {
  if (error.code !== "ENOENT") console.warn(`[lr-web] .env can't be read: ${error.message}`);
}
