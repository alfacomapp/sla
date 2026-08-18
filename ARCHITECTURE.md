# Arsitektur SLA Help Desk

## Komponen

| Komponen | Fungsi |
| --- | --- |
| GitHub Pages | Hosting frontend static HTML, CSS, dan JavaScript |
| Cloudflare Worker | Proxy API, CORS, dan penyimpanan secret token |
| Google Apps Script | Backend API dan business logic |
| Google Sheets | Database tabular untuk user, tiket, komentar, policy, session, audit |

## Database Sheet

### Users

Menyimpan akun dan role.

Kolom penting:

- `id`
- `name`
- `email`
- `role`
- `team`
- `status`
- `passwordSalt`
- `passwordHash`

### Tickets

Menyimpan tiket help desk.

Kolom penting:

- `number`
- `title`
- `description`
- `category`
- `priority`
- `status`
- `requesterEmail`
- `assigneeName`
- `firstResponseDueAt`
- `resolutionDueAt`
- `slaStatus`

### Comments

Menyimpan komentar publik dan internal.

Kolom penting:

- `ticketId`
- `authorName`
- `visibility`
- `body`
- `createdAt`

### SLAPolicies

Menyimpan target SLA per priority.

Kolom penting:

- `priority`
- `firstResponseMinutes`
- `resolutionMinutes`
- `businessHours`
- `active`

### Sessions

Menyimpan session login berbasis hashed token.

### AuditLog

Menyimpan jejak aksi penting.

## API Actions

Frontend mengirim JSON ke Cloudflare Worker. Worker meneruskan ke Apps Script.

| Action | Fungsi |
| --- | --- |
| `login` | Login user dan membuat session |
| `logout` | Menghapus session |
| `bootstrap` | Mengambil user, ticket, comments, users, policies |
| `createTicket` | Membuat tiket baru |
| `updateTicket` | Mengubah status, priority, assignee |
| `addComment` | Menambah komentar publik/internal |
| `createUser` | Membuat user baru |
| `updateUser` | Mengubah user |
| `savePolicy` | Membuat/mengubah SLA policy |

## SLA Logic

Status SLA dihitung dari:

- `firstResponseDueAt`
- `resolutionDueAt`
- `firstRespondedAt`
- `resolvedAt`
- `status`

Output:

- `On Track`
- `At Risk`
- `Breached`
- `Met`

Policy business hours memakai jam kerja 08:00-17:00, Senin-Jumat.
