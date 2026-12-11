# LR Web

Satu aplikasi untuk alur kerja LoadRunner: **tulis skrip → jalankan → analisis hasil**.
Gabungan dari dua tool:

- **VuGen** (asal: `vugen-web`) — editor + runner skrip VuGen: edit C, compile ke JS, run, hasil live via SSE.
- **Analysis** (asal: `lra-web`) — dashboard raw result LoadRunner: upload ZIP, analitik DuckDB, Chart.js.

Satu URL, satu login profile, satu proses Node.

**Author:** Moh. Iqbal Firman Ardiansyah

## Requirement

- Node.js **22.5 atau lebih baru** (panel Errors memakai `node:sqlite` bawaan).
- Tidak butuh internet saat berjalan: Chart.js sudah ada di `public/vendor/`, font memakai font sistem, DuckDB tidak memakai extension.

## Menjalankan

**Development** (Vite + hot reload):

```powershell
npm install
npm run dev
```

**Production** (tanpa Vite, cukup Node.js):

```powershell
npm run build
npm start
```

Keduanya di port `8787` dan bisa dibuka lewat IP mesin, mis. `http://10.1.2.3:8787` (alamatnya dicetak saat start). `server.js` mengirim file statis ter-gzip dan dengan header
cache: aset ber-hash di `dist/assets/` di-cache browser permanen, `index.html` selalu dicek ulang
(ETag), jadi versi baru langsung terpakai setelah deploy. Mode dipilih lewat tab di top bar:
`#/vugen` dan `#/analysis/<halaman>` (bookmark lama lra-web seperti `#/tps` diarahkan otomatis).

## Environment variable

Isi di file `.env` di folder aplikasi (salin dari `.env.example`). `npm run dev` dan `node server.js`
sama-sama membacanya; env yang diset di shell / service menimpa nilai di `.env`.

| Variabel | Default | Keterangan |
|---|---|---|
| `HOST` | `0.0.0.0` | Alamat listen `server.js` dan dev server. Default bisa diakses lewat IP dari komputer lain; isi `127.0.0.1` untuk localhost saja. |
| `PORT` | `8787` | Port `server.js`. |
| `LR_WEB_SCRIPT_ROOTS` | — (semua folder) | Folder skrip yang boleh dibuka/diedit VuGen, dipisah `;`, mis. `D:\Scripts;E:\Shared\VuGen`. **Isi di server.** |
| `VUGEN_PROJECTS` | — | Project VuGen: `nama=folder root`, dipisah `;`, mis. `kopra=C:/document/script`. Muncul di tombol **Browse**; root-nya otomatis diizinkan. |
| `VUGEN_DEFAULT_PROJECT` | project pertama | Project yang dibuka duluan di **Browse**, mis. `kopra`. |
| `VUGEN_SCRIPT_LIBRARY` | — | Cara lama: satu folder library, jadi project bernama `default` bila `VUGEN_PROJECTS` kosong. |
| `VUGEN_CACHE_DIR` | `.cache` | Lokasi cache build dan hasil run VuGen. |
| `LR_MAX_UPLOAD_BYTES` | 8 GB | Batas ukuran ZIP upload Analysis. |
| `LR_MAX_EXTRACT_BYTES` | 24 GB | Batas total hasil ekstrak ZIP. |
| `LR_DUCKDB_MEMORY_LIMIT` | separuh RAM (1–8 GB) | `memory_limit` DuckDB, mis. `8GB`. |
| `LR_DUCKDB_THREADS` | otomatis | Jumlah thread DuckDB, mis. `2` untuk mesin kecil. |
| `LR_WEB_CACHE_MAX_AGE_DAYS` | `30` | Cache result Analysis yang tidak dipakai selama ini dihapus otomatis. `0` = tidak pernah. |
| `LR_WEB_CACHE_MAX_GB` | `0` (tanpa batas) | Batas total ukuran cache result; yang paling lama tidak dipakai dihapus duluan. |
| `LR_WEB_NO_AUTH` | — | `1` = lewati cek profile (hanya untuk development). |

Semua folder data (`.cache/`, `.loadrunner-cache/`, `.loadrunner-uploads/`, `profiles.json`,
`projects.json`, `.env`) relatif terhadap folder tempat server dijalankan, jadi jalankan dari folder aplikasi.

### Project VuGen (admin)

Satu project = nama + folder root. Struktur folder root: `<root>/<channel>/<folder script>`, mis.
`C:/document/script/KOPRA/BP_Transfer`. Tombol **Browse** di VuGen menampilkan pilihan project,
channel, lalu script; project default dibuka duluan dan kolom path memakai root-nya sebagai contoh.
Selama belum ada script terbuka, VuGen menampilkan halaman awal: script yang terakhir dibuka di
browser itu dan isi project terpilih. Script yang terbuka tampil sebagai breadcrumb
`kopra / KOPRA / BP_Transfer` di toolbar.

- Awal: dari `.env` (`VUGEN_PROJECTS`, `VUGEN_DEFAULT_PROJECT`).
- Admin (layar profile, ketik `admin`) bisa menambah/menghapus project dan memilih default di bagian
  **VuGen projects**. Hasilnya disimpan di `projects.json` dan menggantikan daftar dari `.env`;
  **Reset to .env** menghapus file itu.
- Project dari admin harus berada di dalam `LR_WEB_SCRIPT_ROOTS` atau root `VUGEN_PROJECTS` (bila
  diisi): admin hanya label, jadi tidak boleh memperluas folder yang diizinkan operator server.

### Fitur bersama

- **Save tidak saling menimpa.** Bila file sudah disimpan orang lain sejak dibuka, Save menampilkan
  pilihan *Overwrite* / *Reload from server* / *Cancel*. File yang ditimpa selalu dibackup ke `.cache`.
- **Panel admin** (layar profile, ketik `admin`) dibagi tab: *Profiles*, *VuGen projects*,
  *Result caches*, dan *Server* (versi, uptime, memori, disk, ukuran folder data, run VuGen yang
  sedang berjalan beserta tombol Stop).
- **Analysis → Export Report**: satu file `.html` berisi ringkasan, semua grafik (PNG tertanam), dan
  semua tabel dengan filter yang sedang aktif. Bisa dibuka tanpa internet atau dicetak ke PDF.

## Deploy ke server Windows tanpa internet

`npm install` tidak bisa dijalankan di server, jadi paket dirakit di mesin yang punya internet.
DuckDB adalah native addon: `node_modules` harus untuk **Windows x64**.

1. Di mesin dengan internet (folder repo ini):
   ```powershell
   npm ci
   npm run build
   ```
   Lalu siapkan `node_modules` production untuk Windows di folder terpisah:
   ```powershell
   npm ci --omit=dev --os=win32 --cpu=x64
   ```
2. Salin ke server: `dist/`, `server/`, `server.js`, `package.json`, `profiles.json`, `.env.example`, dan
   `node_modules/` (production, win32-x64). Vite dan devDependencies tidak perlu.
3. Pasang Node.js 22.5+ di server dari installer `.msi` yang dibawa offline.
4. Salin `.env.example` jadi `.env`, sesuaikan (mis. `VUGEN_PROJECTS=kopra=C:/document/script`), lalu
   jalankan dari folder aplikasi:
   ```powershell
   node server.js
   ```
   Tanpa `LR_WEB_SCRIPT_ROOTS` / `VUGEN_PROJECTS`, server menampilkan peringatan saat start.
5. Buka port 8787 di Windows Firewall supaya bisa diakses lewat IP (PowerShell sebagai Administrator):
   ```powershell
   New-NetFirewallRule -DisplayName "LR Web 8787" -Direction Inbound -Protocol TCP -LocalPort 8787 -Action Allow -Profile Domain,Private
   ```
   Tambahkan `-RemoteAddress 10.0.0.0/8` (sesuaikan subnet kantor) untuk membatasi asal akses. User lalu
   membuka `http://<ip-server>:8787`; cek IP server dengan `ipconfig` atau lihat log saat `node server.js` start.
   Agar hidup otomatis setelah restart, daftarkan lewat Task Scheduler (trigger *At startup*,
   *Start in* = folder aplikasi) atau NSSM.

Catatan Windows:

- Kalau antivirus mengunci file `.wal` DuckDB (error `EBUSY`), kecualikan folder `.loadrunner-cache`.
- VuGen membuka skrip dari **path di disk server**. Untuk network share (`\\server\share`), akun yang
  menjalankan service harus punya akses ke share itu.

## Keamanan

Profile hanya **label pemakai, bukan autentikasi**: tidak ada password, cookie bisa dipalsukan, dan
siapa pun bisa masuk sebagai `admin`. Admin bisa membaca path mana pun di server (`/api/load`),
menghapus cache, dan mengelola profile. Cukup untuk alat internal tim; tambahkan login sungguhan
sebelum dibuka ke jaringan yang lebih luas.

- VuGen membaca dan menyimpan file di folder skrip yang dibuka. **Isi `LR_WEB_SCRIPT_ROOTS`** supaya
  hanya folder skrip yang bisa dibuka. Folder aplikasi LR Web sendiri (dan folder induknya) selalu
  ditolak, kecuali `samples/`, supaya Save tidak bisa menimpa kode server.
- `web_js_run` menjalankan JavaScript dari skrip di `node:vm`, yang **bukan** sandbox keamanan.
  Jalankan hanya skrip dari orang yang dipercaya.
- Server listen di semua alamat (`0.0.0.0`) supaya bisa dibuka lewat IP. Batasi lewat firewall Windows
  (hanya subnet kantor) atau isi `HOST=127.0.0.1` bila hanya untuk mesin itu sendiri.

## Struktur

```
server.js                 server production (node:http): /api/* + file statis dist/
vite.config.js            dev server + konfigurasi vitest
server/
  routes/index.js         route table tunggal semua /api (VuGen + Analysis)
  routes/session.js       login profile, kelola profile, admin cache (cookie lr-web-profile)
  routes/analysis.js      endpoint query dashboard (DuckDB di-import lazy)
  routes/upload.js        upload ZIP, load path server (admin), progres
  analysis/               modul server lra-web (cache DuckDB, loader, errors, unzip, ...)
  compiler/ runtime/ runs/ project/ tools/ profiles/   modul server vugen-web
src/
  main.js                 shell: top bar, login profile, router mode (lazy-load)
  shell/                  profile picker + state profile bersama
  vugen/                  frontend VuGen (template.js = markup, main.js = aplikasi)
  analysis/               frontend Analysis (template.js = markup, main.js = aplikasi)
  shared/                 util bersama semua mode (escapeHtml)
  style.css               entry Tailwind tunggal (+ gaya shell)
  theme.css               design token: semua warna aplikasi
samples/                  contoh skrip VuGen
```

## Catatan penggabungan

Mengikuti `MERGE-PLAN.md` (2026-12-09), dengan beberapa penyesuaian:

- **Mode tetap hidup, tidak di-destroy.** Tiap mode dipasang sekali saat pertama dibuka lalu hanya
  disembunyikan saat pindah mode. File yang terbuka di editor dan result yang sudah di-load tidak
  hilang, dan `main.js` kedua aplikasi tidak perlu ditulis ulang jadi `mount()/unmount()`.
  Akibatnya ID elemen harus unik lintas mode: `#status` milik Analysis menjadi `#lraStatus`.
- **CSS dibatasi per mode lewat `body[data-mode]`**, bukan `.mode-vugen/.mode-analysis`, supaya
  overlay yang ditempel ke `<body>` (dialog, toast, modal) tetap mendapat gaya yang benar.
- **Profile picker bersama memakai versi lra-web** (punya kelola cache untuk admin).
  `profilePicker.js` vugen-web dihapus.
- `server/analysis/errors.js` meng-import `src/analysis/state.js` dan `src/analysis/state.js`
  meng-import `server/analysis/group-utils.js` (modul murni yang dipakai server dan browser).
- **Satu tema untuk dua mode: tema gelap VuGen.** Tema terang/gelap lra-web, tombol ganti tema,
  latar crosshatch, dan web font (Space Grotesk/JetBrains Mono) dihapus. Kedua mode memakai font sistem
  dan warna yang sama.

## Bahasa UI

Semua teks yang tampil ke pemakai (label, tombol, pesan error, log run) berbahasa **Inggris**,
seperti istilah LoadRunner. Komentar kode tetap bahasa Indonesia.

## Tema dan aturan gaya

Semua warna didefinisikan sekali di `src/theme.css` (`@theme static`, Tailwind v4). VuGen dan
Analysis memakai token yang sama, dengan aturan yang sama:

- Di markup, pakai utility token: `bg-surface`, `bg-raised`, `text-fg`, `text-muted`,
  `border-line`, `bg-accent text-on-accent`, `text-danger`, `bg-ok/20`. Jangan pakai warna hex
  (`bg-[#141922]`) atau palet bawaan Tailwind (`text-red-400`).
- Di CSS dan JS, pakai variabelnya: `var(--color-accent)`. Untuk versi transparan pakai
  `color-mix(in srgb, var(--color-danger) 20%, transparent)`, bukan `rgba(...)`.
- Font monospace memakai class `font-mono`, bukan `style="font-family: ..."`.
- Warna seri grafik diambil dari `--color-chart-1..6` lewat `chartColor(index)`
  (`src/analysis/format.js`). Nilainya harus hex karena Chart.js membuat gradien dari situ.
- `@theme static` dipakai supaya token yang hanya dibaca dari JS (palet grafik) tidak dibuang
  Tailwind saat build.

Yang sengaja tetap hex: warna syntax highlighting CodeMirror dan minimap editor, serta HTML
snapshot respons yang ditampilkan di iframe terpisah.

Test: semua lulus (`npm test`). Test yang menjalankan proses run sungguhan bisa sesekali timeout
kalau mesin sedang sangat sibuk; ulangi saja.