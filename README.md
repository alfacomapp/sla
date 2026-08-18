# SLA Help Desk System

Aplikasi SLA Help Desk profesional dengan arsitektur:

- Google Sheets sebagai database
- Google Apps Script sebagai backend API
- Cloudflare Worker sebagai proxy dan CORS layer
- GitHub Pages sebagai frontend

Frontend sudah bisa dicoba dalam mode demo dari `frontend/index.html`. Untuk online production, ikuti panduan lengkap di [docs/DEPLOY_GUIDE.md](docs/DEPLOY_GUIDE.md). Alur role tersedia di [docs/USER_ROLE_FLOW.md](docs/USER_ROLE_FLOW.md).

## Struktur Project

```text
sla-helpdesk-system/
  frontend/                 Static app untuk GitHub Pages
  backend-appscript/         Google Apps Script backend
  cloudflare-worker/         Worker proxy untuk API
  .github/workflows/         GitHub Pages deployment workflow
  docs/                      Panduan deploy dan arsitektur
```

## Role

| Role | Akses utama |
| --- | --- |
| Admin | Kelola user, SLA policy, semua tiket, report |
| SLA Manager | Monitor SLA, report, policy |
| Supervisor | Monitor queue, report, policy |
| Agent L1 | Triage, first response, update tiket |
| Agent L2 | Eskalasi dan penyelesaian teknis lanjut |
| Requester | Buat tiket, komentar, close/reopen tiket sendiri |

## Default Admin

Setelah `setupDatabase()` dijalankan di Apps Script:

- Email: `admin@sla.local`
- Password: `Admin#12345`

Segera buat admin baru dengan password kuat, lalu ubah status default admin menjadi `Inactive` di sheet `Users`.

## Alur Data

```mermaid
flowchart LR
  A[Browser / GitHub Pages] --> B[Cloudflare Worker Proxy]
  B --> C[Google Apps Script Web App]
  C --> D[(Google Sheets Database)]
  D --> C
  C --> B
  B --> A
```

## Online Checklist

1. Buat Google Sheet dan pasang backend Apps Script.
2. Jalankan `setupDatabase()` untuk membuat tab database.
3. Deploy Apps Script sebagai Web App.
4. Deploy Cloudflare Worker dan isi environment variables.
5. Update `frontend/assets/js/config.js` dengan Worker URL dan `DEMO_MODE: false`.
6. Push project ke GitHub.
7. Aktifkan GitHub Pages dengan source GitHub Actions.
8. Update CORS Worker ke URL GitHub Pages final.
9. Login sebagai admin dan buat user production.

Panduan detail ada di [docs/DEPLOY_GUIDE.md](docs/DEPLOY_GUIDE.md).
