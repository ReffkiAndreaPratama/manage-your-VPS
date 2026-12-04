# AGENTS.md — FleetPanel

## Tujuan
Self-hosted panel pengelolaan **VPS/server fleet + tim**. Kelola inventaris, SSH, service, monitoring, log, Docker, backup, deploy, multi-user RBAC, alerting, audit.

## Stack & struktur
- Monorepo **npm workspaces**. Node 22 + TS. Backend **Fastify 5** (`apps/api`). Frontend **React 18 + Vite + TS** (`apps/web`). Tipe bersama `@fleetpanel/shared` (`packages/shared`).
- **DB:** SQLite `node:sqlite` (`apps/api/src/db.ts`). Layer DB sengaja dipisah; **target production PostgreSQL**. Schema di `migrate()`.
- **Akses server: agentless SSH** (`ssh2`, `apps/api/src/ssh.ts`). Metric dari `/proc` + `df`. systemd & Docker over SSH.

## Perintah
```bash
npm install
npm run build      # shared -> api -> web
npm test           # API tests
npm run typecheck  # per workspace (jika ada)
npm run dev        # dev workspaces
```
Build API `tsc`; web `tsc -p tsconfig.json && vite build`. 

## Konvensi
- TS `strict`. CommonJS backend, ESM frontend. Shared = tipe saja.
- Route di `apps/api/src/routes/*`, pakai `preHandler: requireAuth|requireOperator|requireAdmin`. Audit sensitif via `recordAudit`.
- **Jangan kembalikan secret.** Simpan `secret_enc`/`passphrase_enc`; enkripsi `crypto.encryptNullable`. 
- **Validasi & shell-quote** semua input; nama service/container dengan regex; jangan interpolasi mentah ke shell. Lihat `shell.ts`.
- Frontend panggil API via `api()` (`apps/web/src/api.ts`); WS via `wsUrl`.
- Style ikut file sekitar; jangan tambah dependency tanpa alasan.

## Keamanan (wajib jaga)
- RBAC; least privilege; SSH key khusus; user OS terbatas; **jangan ekspos Docker socket** (over SSH).
- Secret **tidak di log/commit**; `.gitignore` `data`, `secret.key`, `.env`. Set `FLEETPANEL_SECRET_KEY` di prod.
- Audit semua aksi sensitif; **rate limiting** in-memory; CSRF hardening (roadmap); TLS; panel di balik proxy; 2FA.
- Backup & restore panel sendiri; uji restore.

## Yang diketahui belum selesai (scaffolding)
Lihat README "Yang masih scaffolding". Backup/deploy adalah scaffold, **bukan** production-safe. Notifikasi email/Telegram belum. OIDC/SSO belum (2FA/TOTP sudah). PostgreSQL belum. Job queue belum. `npm audit` punya transitive findings.

## Jangan
- Jangan tulis secret ke file/log/commit. Jangan `eval`. Jangan jalankan perintah user tanpa validasi/audit. Jangan lewati RBAC. Jangan kembalikan `secret_enc`. Jangan diam-diam klaim fitur selesai yang scaffolding.
