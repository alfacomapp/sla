# User Role Flow

```mermaid
flowchart TD
  A[Requester login] --> B[Buat tiket]
  B --> C[System membuat nomor tiket]
  C --> D[System hitung priority dan SLA due date]
  D --> E[Agent L1 melakukan triage]
  E --> F{Informasi lengkap?}
  F -- Tidak --> G[Waiting User]
  G --> H[Requester melengkapi informasi]
  H --> E
  F -- Ya --> I[First response]
  I --> J{Selesai di L1?}
  J -- Ya --> K[Resolved]
  J -- Tidak --> L[Escalated ke L2]
  L --> M[Agent L2 investigasi]
  M --> N{Butuh approval?}
  N -- Ya --> O[Supervisor / Manager review]
  O --> P{Approved?}
  P -- Tidak --> Q[Closed dengan alasan]
  P -- Ya --> R[Perbaikan dilakukan]
  N -- Tidak --> R
  R --> K
  K --> S{Requester menerima?}
  S -- Tidak --> T[Reopened]
  T --> E
  S -- Ya --> U[Closed]
  U --> V[Audit log dan report SLA]
```

## Permission Matrix

| Fitur | Requester | Agent L1 | Agent L2 | Supervisor | SLA Manager | Admin |
| --- | --- | --- | --- | --- | --- | --- |
| Buat tiket | Ya | Ya | Ya | Ya | Ya | Ya |
| Lihat tiket sendiri | Ya | Ya | Ya | Ya | Ya | Ya |
| Lihat semua tiket | Tidak | Ya | Ya | Ya | Ya | Ya |
| Update status tiket | Terbatas | Ya | Ya | Ya | Ya | Ya |
| Komentar internal | Tidak | Ya | Ya | Ya | Ya | Ya |
| Escalate tiket | Tidak | Ya | Ya | Ya | Ya | Ya |
| Report SLA | Tidak | Ya | Ya | Ya | Ya | Ya |
| Kelola SLA policy | Tidak | Tidak | Tidak | Ya | Ya | Ya |
| Kelola user | Tidak | Tidak | Tidak | Tidak | Tidak | Ya |
