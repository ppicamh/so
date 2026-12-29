# Stok Opname — Almanar Herbafit (Standalone PWA)

Aplikasi **Stok Opname Gudang CV. Almanar Herbafit** berbasis **Progressive Web App (PWA)** yang di-host secara mandiri di **GitHub Pages** dan terhubung ke **Google Sheets** melalui REST API **Google Apps Script**.

Versi ini menggantikan arsitektur lama (embedded GAS / iframe) agar waktu muat jauh lebih ringan, kamera scanner berjalan langsung di dalam halaman (*in-page*), mendukung **mode Blind Count**, dan dapat di-install ke layar utama HP Android.

---

## Arsitektur Sistem

```text
[ Perangkat Operator (HP / PC / PWA) ]
        │  HTML, CSS, JS (GitHub Pages CDN)
        ▼
[ index.html + app.js + sw.js ]
        │  HTTP POST (text/plain;charset=utf-8)
        ▼
[ Google Apps Script Web App (Code.gs) ]
        │  LockService + CacheService (Chunked, 5 menit)
        ▼
[ Google Sheets Database ]
  ├── data   (Master Barang & Lokasi Rak)
  ├── so     (Riwayat & Hasil Stock Opname)
  ├── upload (Data Stok Sistem dari Excel)
  └── users  (Akun default saat setupDatabase)
```

---

## Fitur Utama

### 1. Stock Opname (S/O) & Scanning
* **Pilih Operator:** Pemilihan operator aktif (`Fadlullah`, `Nanang`, `Riyan`, `Sigit`) yang tersimpan di `localStorage`.
* **Kamera Scanner In-Page:** Memindai barcode/QR langsung dari kamera belakang di dalam modal halaman tanpa jendela popup (`html5-qrcode`).
* **Bluetooth HID Scanner:** Mendukung scanner fisik Bluetooth dengan deteksi kecepatan ketik, umpan balik suara berbeda (**OK**, **Parsial**, **Tidak Ditemukan**), serta riwayat 5 scan terakhir.
* **Mode Scan Otomatis:** Membuka ulang kamera scanner secara otomatis setelah hasil SO berhasil disimpan.
* **Pencarian Cepat & Autocomplete:** Filter nama barang atau SKU secara lokal dengan *debounce* 150 ms.

### 2. Mode Blind Count (Sembunyikan Stok Sistem)
* Toggle **Sembunyikan Stok Sistem** di halaman S/O (status tersimpan di `localStorage`).
* Saat aktif, angka **Stok Sistem** pada dropdown pencarian, kartu detail barang, dan kotak **Selisih** disembunyikan agar operator menghitung fisik secara murni.
* Nilai `stok_sistem` dan `selisih` tetap otomatis direkam ke sheet `so` dan tetap tampil lengkap di tab **Laporan SO**.

### 3. Numpad & Kalkulator Bawaan
* Mendukung input angka desimal dengan tanda titik (`.`) maupun koma (`,`).
* Mendukung ekspresi aritmatika langsung (contoh: `12*5+3`, `×`, `÷`, `:`) dan bisa langsung disubmit tanpa harus menekan `=` terlebih dahulu.
* Dilengkapi pintasan pengali cepat (`x12`, `x24`, `x48`, `x60`, `x100`) dan tombol `Reset`.

### 4. Cetak Label Barcode & QR
* **Thermal 60×40 mm (XPrinter 420B):** Area cetak efektif `57×37 mm` (margin `1.5 mm`), mendukung cetak multi-label tanpa terpotong, mode **1D (CODE128) / QR**, toggle **Hasil SO / Lokasi Rak / Tanggal SO**, dan pratinjau.
* **Massal A4 & F4 Landscape:** Pilihan layout `2x7` (10×4 cm), `2x7_kosong`, `f4_2x3` (15×6.5 cm), `f4_2x3_kosong`, `3x8`, dan `4x10`, dilengkapi filter Lokasi Rak & status stok, serta opsi **Pratinjau**, **Cetak**, dan **Unduh PDF**.
* **Cetak dari Laporan SO:** Memilih baris hasil SO tertentu untuk langsung dicetak labelnya.
* **Prioritas Nama Label:** Menggunakan kolom `Nama_Label` jika diisi, atau fallback ke `Nama Barang` (dengan pembersihan teks dalam tanda kurung sesuai pengaturan `cleanName`).

### 5. Laporan & Manajemen Data
* **Laporan SO:** Filter rentang tanggal (akurasi zona waktu **WIB** `T00:00:00` – `T23:59:59.999`), operator, status selisih (`kurang`, `lebih`, `sesuai`), pencarian teks, *sorting* kolom, **Pilih Semua** mengikuti hasil filter aktif, serta ekspor **Excel (.xlsx)** dan **PDF**.
* **Laporan Barang:** Rekap status seluruh barang (**Sudah SO** / **Belum SO**), jumlah fisik terakhir, tanggal SO terakhir, filter kategori & rentang tanggal WIB, serta ekspor **Excel** dan **PDF**.
* **Upload Data & Produk Manual:** Unggah batch `.xlsx`/`.xls`/`.csv` untuk memperbarui stok sistem (`upload`) atau master barang (`data`), input produk satuan manual, cek koneksi API, dan tombol *Setup/Sinkronisasi Database*.

### 6. Optimasi Performa & Keandalan
* **Server-Side Cache (`CacheService`):** Cache master data dengan dukungan *chunking* (TTL 5 menit) yang otomatis dibersihkan setiap ada penyimpanan SO, upload data, atau penambahan produk.
* **Client-Side Cache (`sessionStorage`):** Menyimpan master data di browser selama 5 menit untuk mempercepat navigasi.
* **Anti-Bentrok (`LockService`):** Melindungi seluruh fungsi tulis (`saveStockOpname`, `saveUploadedStock`, `saveUploadedMaster`, `addSingleProduct`, `setupDatabase`) saat beberapa operator menyimpan bersamaan.
* **Parsing Angka Fleksibel:** Menangani format ribuan/desimal Indonesia (`1.500,25` atau `12,5`) maupun US (`1,500.25`).
* **Lazy Loading Library:** `xlsx`, `jspdf`, `jspdf-autotable`, `JsBarcode`, `qrcode`, dan `html5-qrcode` hanya diunduh saat fitur terkait digunakan.
* **Anti-Index:** Tag `<meta name="robots" content="noindex, nofollow">` terpasang di `index.html`.

---

## Struktur File

| File | Lokasi Hosting | Fungsi |
| :--- | :--- | :--- |
| `Code.gs` | Google Apps Script | Backend JSON REST API (`doGet` & `doPost`), caching, lock, akses Sheets |
| `index.html` | GitHub Pages | Antarmuka utama, modal cetak, kamera in-page, registrasi Service Worker |
| `app.js` | GitHub Pages | Controller Alpine.js, panggilan API `fetch()`, scanner, kalkulator, generator label/PDF |
| `manifest.json` | GitHub Pages | Konfigurasi instalasi PWA (nama, ikon, warna tema, mode standalone) |
| `sw.js` | GitHub Pages | Service Worker strategi *network-first* untuk caching aset PWA |

### Library Eksternal (via CDN)
* **Dimuat awal:** Tailwind CSS, Alpine.js v3, Google Fonts (`Poppins` & `IBM Plex Mono`).
* **Dimuat *on-demand*:** `xlsx@0.18.5`, `jspdf@2.5.1`, `jspdf-autotable@3.5.28`, `jsbarcode@3.11.5`, `qrcode@1.4.4`, `html5-qrcode@2.3.8`.

---

## Skema Database Google Sheets

Buat atau siapkan Google Spreadsheet dengan 4 sheet berikut (bisa dibuat otomatis melalui tombol **Setup/Sinkronisasi Database** di tab **Upload Data**):

| Nama Sheet | Kolom (Baris 1) | Keterangan |
| :--- | :--- | :--- |
| `data` | `Barcode/SKU`, `Nama Barang`, `Kategori`, `Satuan`, `Lokasi`, `Nama_Label` | Master daftar barang & lokasi rak |
| `so` | `timestamp`, `user`, `sku`, `nama`, `stok_fisik`, `stok_sistem`, `selisih` | Log seluruh hasil stok opname |
| `upload` | `Nama Barang`, `Size`, `Masuk`, `Keluar`, `Sisa`, `Stok Minimal` | Stok sistem acuan (`Size` dicocokkan ke SKU, `Sisa` dibaca sebagai stok) |
| `users` | `username`, `password`, `nama`, `role` | Dibuat saat `setupDatabase()` (SHA-256) untuk kompatibilitas struktur |

---

## Panduan Setup & Deployment

### Langkah 1 — Deploy Backend (`Code.gs`)
1. Buka Google Spreadsheet Anda → **Extensions → Apps Script**.
2. Ganti seluruh isi `Code.gs` dengan versi terbaru dan pastikan konstanta `SPREADSHEET_ID` sesuai dengan ID Spreadsheet Anda.
3. Pilih fungsi `checkDatabaseConnection` pada dropdown toolbar lalu klik **Run** satu kali untuk menyetujui izin akses (*Authorization*).
4. Klik **Deploy → New deployment**:
   * **Select type:** Web app
   * **Execute as:** Me
   * **Who has access:** **Anyone**
5. Klik **Deploy**, lalu salin **Web App URL** (berakhiran `/exec`).

### Langkah 2 — Hubungkan & Publikasikan Frontend (GitHub Pages)
1. Unggah `index.html`, `app.js`, `manifest.json`, dan `sw.js` ke root repository GitHub Anda.
2. Buka `app.js`, lalu tempelkan URL `/exec` pada baris pertama:
   ```javascript
   const API_URL = '[https://script.google.com/macros/s/ID_DEPLOYMENT_ANDA/exec](https://script.google.com/macros/s/ID_DEPLOYMENT_ANDA/exec)';
   ```
3. Buka **Settings → Pages** pada repository GitHub:
   * **Source:** Deploy from a branch
   * **Branch:** `main` / `/ (root)` → **Save**
4. Tunggu sekitar 1 menit, lalu buka alamat HTTPS GitHub Pages yang muncul.
5. Masuk ke tab **Upload Data** → cek status **API Google Sheets** harus `TERHUBUNG`. Jika sheet belum lengkap, klik **Setup/Sinkronisasi Database**.

### Langkah 3 — Install di HP Android
Buka URL GitHub Pages di **Google Chrome Android** → ikon menu titik tiga (`⋮`) → **Tambahkan ke layar utama / Install app**.

---

## Cara Update Versi Aplikasi

* **Perubahan pada `index.html` atau `app.js`:**
  1. Push perubahan ke GitHub.
  2. Naikkan nilai `CACHE_NAME` di baris pertama `sw.js` (contoh: `'so-almanar-v1'` → `'so-almanar-v2'`).
  3. Setelah GitHub Pages selesai build (±1 menit), operator cukup menutup dan membuka ulang aplikasi 1 kali agar cache lama terhapus dan tampilan baru termuat.
* **Perubahan pada `Code.gs`:**
  * Klik **Deploy → Manage deployments → Edit (ikon pensil) → Version: New version → Deploy**. Jangan membuat *New deployment* baru agar URL `/exec` tidak berubah.

---

## Troubleshooting Singkat

| Kendala | Penyebab Umum | Solusi |
| :--- | :--- | :--- |
| **`blocked by CORS policy`** | Akses Web App GAS bukan **Anyone**, atau header `fetch()` diubah menjadi `application/json`. | Ubah *Who has access* ke **Anyone** dan pastikan `app.js` tetap memakai `'Content-Type': 'text/plain;charset=utf-8'`. |
| **`Unexpected token '<'`** | URL di `app.js` berakhiran `/dev` atau terjadi error runtime di GAS. | Pastikan memakai URL `/exec` dan cek detail error di menu **Executions** pada editor Apps Script. |
| **Kamera gagal terbuka** | Izin kamera ditolak atau halaman tidak diakses via HTTPS. | Pastikan mengakses lewat link `https://` GitHub Pages dan izinkan akses kamera pada pengaturan browser/aplikasi. |
| **Data baris pertama sheet `upload` tidak terbaca** | Versi `Code.gs` lama memulai loop dari `j = 1`. | Pastikan memakai `Code.gs` terbaru (`j = 0`). |
| **Ukuran cetak thermal meleset** | Margin / skala cetak browser tidak sesuai. | Pada dialog print, pilih ukuran kertas **Custom 60×40 mm**, margin **0 mm / None**, skala **100%**. |
| **Update UI belum muncul di HP** | `CACHE_NAME` di `sw.js` belum dinaikkan. | Ubah nilai `CACHE_NAME`, commit, tunggu ±1 menit, lalu buka ulang aplikasi. |

---

## Catatan Keamanan

* Jangan mengubah pengaturan Web App `Code.gs` dengan membeberkan `SPREADSHEET_ID` atau URL `/exec` secara publik.
* Karena endpoint API menggunakan akses **Anyone** tanpa token sesi, disarankan memakai **repository GitHub Private** (jika tersedia) atau menjaga tautan aplikasi hanya untuk internal tim gudang.
* Perhatikan bahwa data sheet `upload` dan `data` pada tab **Upload Data** bersifat *overwrite* (menimpa seluruh isi lama). Lakukan pencadangan sheet sebelum mengunggah file massal baru.

---

*Dikelola untuk operasional internal gudang **CV. Almanar Herbafit**.*
