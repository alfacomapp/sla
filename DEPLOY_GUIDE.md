# Panduan Online SLA Help Desk

Ikuti urutan ini sampai aplikasi online.

## 1. Siapkan Google Sheet

1. Buka Google Sheets dan buat spreadsheet baru, misalnya `SLA Help Desk Database`.
2. Buka menu `Extensions > Apps Script`.
3. Di Apps Script, buka file `Code.gs`, hapus isinya, lalu isi dengan kode dari `backend-appscript/Code.gs`.
4. Buka `Project Settings`, aktifkan `Show appsscript.json manifest file in editor`.
5. Buka `appsscript.json`, lalu isi dengan kode dari `backend-appscript/appsscript.json`.

## 2. Set Script Properties

Di Apps Script:

1. Buka `Project Settings`.
2. Pada bagian `Script properties`, tambahkan:

| Key | Value |
| --- | --- |
| `PROXY_TOKEN` | Token rahasia acak, contoh `ganti-dengan-token-panjang` |
| `SESSION_HOURS` | `12` |
| `SHEET_ID` | Opsional jika script tidak bound ke spreadsheet |

Catatan:

- `PROXY_TOKEN` harus sama dengan secret `APPS_SCRIPT_TOKEN` di Cloudflare Worker.
- Jangan masukkan token ini ke frontend atau GitHub public repository.

## 3. Buat Struktur Database

1. Di Apps Script editor, pilih fungsi `setupDatabase`.
2. Klik `Run`.
3. Berikan authorization saat diminta.
4. Kembali ke Google Sheet dan pastikan tab berikut dibuat:
   - `Users`
   - `Tickets`
   - `Comments`
   - `Attachments`
   - `SLAPolicies`
   - `Sessions`
   - `AuditLog`

Default admin akan dibuat otomatis:

- Email: `admin@sla.local`
- Password: `Admin#12345`

## 4. Deploy Apps Script sebagai Web App

1. Klik `Deploy > New deployment`.
2. Pilih type `Web app`.
3. Isi:
   - Description: `SLA Help Desk API`
   - Execute as: `Me`
   - Who has access: `Anyone`
4. Klik `Deploy`.
5. Copy `Web app URL`.

URL ini hanya dipakai oleh Cloudflare Worker. Jangan dipasang langsung di frontend.

## 5. Deploy Cloudflare Worker

1. Login ke Cloudflare.
2. Buka `Workers & Pages`.
3. Buat Worker baru, misalnya `sla-helpdesk-proxy`.
4. Buka editor Worker dan isi dengan kode dari `cloudflare-worker/worker.js`.
5. Tambahkan environment variables:

| Key | Value |
| --- | --- |
| `APPS_SCRIPT_URL` | Web App URL dari Apps Script |
| `APPS_SCRIPT_TOKEN` | Isi yang sama dengan `PROXY_TOKEN` |
| `CORS_ALLOWED_ORIGIN` | Sementara isi `*`, nanti ganti ke URL GitHub Pages |

6. Deploy Worker.
7. Copy Worker URL, misalnya `https://sla-helpdesk-proxy.username.workers.dev`.

## 6. Hubungkan Frontend ke Worker

Buka `frontend/assets/js/config.js`, lalu ubah:

```js
window.SLA_CONFIG = {
  API_BASE_URL: "https://sla-helpdesk-proxy.username.workers.dev",
  DEMO_MODE: false,
  APP_NAME: "SLA Help Desk"
};
```

## 7. Upload ke GitHub

1. Buat repository baru di GitHub.
2. Upload semua isi folder `sla-helpdesk-system`.
3. Pastikan file `.github/workflows/pages.yml` ikut terupload.
4. Buka `Settings > Pages`.
5. Pada `Build and deployment`, pilih source `GitHub Actions`.
6. Push ke branch `main` atau jalankan workflow `Deploy Frontend to GitHub Pages`.
7. Tunggu workflow selesai.
8. Copy URL GitHub Pages, biasanya:

```text
https://username.github.io/nama-repository/
```

## 8. Kunci CORS Worker

Setelah GitHub Pages URL sudah ada:

1. Kembali ke Cloudflare Worker.
2. Ubah `CORS_ALLOWED_ORIGIN` dari `*` menjadi URL GitHub Pages final.
3. Deploy ulang Worker.

Contoh:

```text
https://username.github.io
```

Jika repository memakai path seperti `/sla-helpdesk-system/`, origin tetap hanya domain:

```text
https://username.github.io
```

## 9. Tes Production

1. Buka URL GitHub Pages.
2. Login:
   - Email: `admin@sla.local`
   - Password: `Admin#12345`
3. Buat user admin baru dengan password kuat.
4. Buat user Agent L1, Agent L2, dan Requester.
5. Login sebagai Requester dan buat tiket.
6. Login sebagai Agent dan update tiket.
7. Cek tab `Tickets`, `Comments`, dan `AuditLog` di Google Sheets.

## 10. Hardening Setelah Online

Lakukan ini sebelum dipakai banyak user:

- Ganti default admin menjadi `Inactive` setelah admin baru dibuat.
- Pakai password panjang untuk semua role penting.
- Batasi editor Google Sheet hanya untuk admin teknis.
- Jangan share Apps Script Web App URL.
- Jangan commit `PROXY_TOKEN` atau `APPS_SCRIPT_TOKEN`.
- Set `CORS_ALLOWED_ORIGIN` ke domain frontend final.
- Backup Google Sheet secara berkala.

## Troubleshooting

### Login gagal

Cek:

- `frontend/assets/js/config.js` sudah `DEMO_MODE: false`.
- `API_BASE_URL` adalah Worker URL, bukan Apps Script URL.
- `PROXY_TOKEN` di Apps Script sama dengan `APPS_SCRIPT_TOKEN` di Worker.
- Apps Script sudah deploy sebagai Web App dengan access `Anyone`.

### Muncul error CORS

Cek:

- `CORS_ALLOWED_ORIGIN` di Worker berisi origin frontend yang benar.
- Untuk GitHub Pages, origin biasanya `https://username.github.io`.

### Data tidak masuk ke Google Sheet

Cek:

- Fungsi `setupDatabase()` sudah dijalankan.
- Apps Script punya permission ke Google Sheet.
- Jika script tidak bound ke Sheet, set `SHEET_ID`.

### Workflow GitHub Pages gagal

Cek:

- `Settings > Pages` sudah memakai `GitHub Actions`.
- File `.github/workflows/pages.yml` ada di repository.
- Folder `frontend` ada di root repository.
