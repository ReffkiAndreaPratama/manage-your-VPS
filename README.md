# FleetPanel

Self-hosted **VPS & server fleet management** dashboard for **many servers + teams**.
Kelola inventaris, SSH, service, monitoring, log, Docker, backup, deploy, multi-user RBAC, alerting, dan audit log dari satu panel.

> Status: **working MVP / scaffold**. Lihat [Apa yang sudah diimplementasi](#apa-yang-sudah-diimplementasi) dan [Yang masih scaffolding](#yang-masih-scaffolding).

## Stack

- **Backend:** Node.js 22 + TypeScript + **Fastify 5**, WebSocket, **agentless SSH** (`ssh2`).
- **Frontend:** **React 18 + Vite + TypeScript**, `react-router`.
- **Database:** **SQLite** (`node:sqlite`, zero-config) untuk out-of-the-box. *Rekomendasi production: PostgreSQL* (layer DB disiapkan; lihat roadmap).
- **Shared:** `@fleetpanel/shared` tipe bersama.
- **Monorepo:** npm workspaces.

## Keamanan (ringkas)

- **RBAC** `admin` / `operator` / `viewer`.
- **Password hashing scrypt**; session HttpOnly cookie; Bearer token untuk API/WS.
- **Secret SSH key/password terenkripsi at-rest AES-256-GCM** (`FLEETPANEL_SECRET_KEY`; auto-generate `data/secret.key` mode 0600). Secret **tidak pernah dikembalikan API**.
- **Audit log** semua aksi sensitif (login, exec, service/docker action, CRUD, backup/deploy).
- **Least privilege SSH**; validasi nama service/container; shell-quoting; **jangan ekspos Docker socket**; pakai Docker over SSH.
- Lihat `SECURITY.md` (roadmap) & rekomendasi hardening di `AGENTS.md`.

## Quick start

```bash
npm install
npm run build
npm start            # API + web statis di http://localhost:3000
```

Dev (hot reload):

```bash
npm run build -w @fleetpanel/shared
npm run dev -w @fleetpanel/api     # http://localhost:3000
npm run dev -w @fleetpanel/web     # http://localhost:5173 (proxy /api -> :3000)
```

**First-run:** buka http://localhost:3000, klik "Buat admin pertama" (atau `POST /api/auth/register`). Setelah ada user, registrasi publik dimatikan; admin membuat user via `/api/users`.

## Konfigurasi (env)

Lihat `.env.example`. Penting:

| Var | Default | Keterangan |
|---|---|---|
| `FLEETPANEL_PORT` | `3000` | Port API |
| `FLEETPANEL_HOST` | `0.0.0.0` | Bind host |
| `FLEETPANEL_DATA_DIR` | `<cwd>/data` | Folder DB + secret key |
| `FLEETPANEL_DB_PATH` | `<data>/fleetpanel.db` | SQLite path |
| `FLEETPANEL_SECRET_KEY` | auto | Kunci enkripsi secret (disarankan set di prod) |
| `FLEETPANEL_METRICS_INTERVAL_MS` | `60000` | Interval pengumpulan metric (0=off) |
| `FLEETPANEL_WEB_DIST` | `apps/web/dist` | Folder build web |
| `SSH_AUTH_SOCK` | - | Untuk auth `agent` |

## Scripts

- `npm run build` — build shared + api + web (urutan benar)
- `npm test` — test API (node:test)
- `npm run dev` — dev semua workspace
- `npm run typecheck` — per workspace

## Struktur

```
fleetpanel/
├─ apps/
│  ├─ api/         # Fastify API + SSH + DB + alerts + scheduler
│  └─ web/         # React + Vite dashboard
├─ packages/
│  └─ shared/      # tipe bersama
├─ data/           # (runtime) SQLite + secret.key  [gitignored]
└─ ...
```

## API (ringkas)

Auth: `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`.
2FA: `GET /api/auth/2fa/status`, `POST /api/auth/2fa/setup`, `POST /api/auth/2fa/enable`, `POST /api/auth/2fa/disable`; login accepts `totp` / `backupCode`.
Users (admin): `GET/POST /api/users`.
Servers: `GET/POST /api/servers`, `GET/PATCH/DELETE /api/servers/:id`, `POST /api/servers/:id/test`, `POST /api/servers/:id/exec`, `GET /api/servers/:id/metrics`, `POST /api/servers/:id/metrics/collect`.
Services: `GET /api/servers/:id/services`, `GET .../services/:name/status`, `POST .../services/:name/action`.
Docker: `GET /api/servers/:id/docker/containers`, `POST .../containers/:cid/action`, `GET .../containers/:cid/logs`.
Logs: `GET /api/servers/:id/logs`, WS `GET /api/servers/:id/logs/stream`.
Terminal: WS `GET /api/servers/:id/terminal`.
Audit (admin): `GET /api/audit`.
Alerts: `GET/POST/PATCH/DELETE /api/alerts/rules`, `GET /api/alerts/events`.
Backups: `GET/POST/DELETE /api/backups`, `POST /api/backups/:id/run`.
Deploy: `GET/POST/DELETE /api/deployments`, `POST /api/deployments/:id/run`.
Health: `GET /api/health`.

## Apa yang sudah diimplementasi

- Monorepo TypeScript + build + test (`tsc`, Vite, node:test).
- **Auth** first-run admin, login/logout, session, **RBAC**, admin user management.
- **Server inventory** CRUD; **agentless SSH**; test connection; **exec** (audited).
- **Service management** systemd list/status/start/stop/restart/reload/enable/disable.
- **Docker** list + start/stop/restart/pause/unpause/remove + logs (over SSH).
- **Logs** read + streaming (journalctl/file/docker) via WebSocket; **web terminal** (WS shell).
- **Monitoring** CPU/RAM/disk/load/uptime via `/proc`; time-series storage; periodic scheduler; **alert rules** + events + **webhook** notification (+ `console`); offline detection.
- **Multi-user** + **audit log**.
- **2FA/TOTP** (RFC 6238, SHA-1, 6 digit, window ±1) + **backup codes** (hashed, single-use); secret terenkripsi; audit.
- **Rate limiting** in-memory (login/register/2FA/exec) `429` + `Retry-After` + `X-RateLimit-*`.
- **Backup** jobs + on-server tar run (scaffold).
- **Deploy** git pull + systemd restart (scaffold).
- **React UI**: login, dashboard, server detail (overview/services/logs/docker/exec/metrics/terminal), users, audit, alerts.

## Yang masih scaffolding / TODO

- **PostgreSQL** production backend (saat ini SQLite; disarankan migrasi).
- **Backup production:** restic/borg, encryption, offsite, retention, **restore verification**, scheduling worker.
- **Deploy production:** build step, hooks, rollback, multi-stage, secrets, notifications.
- **Notifikasi:** email SMTP, Telegram Bot; dedup/escalation; on-call.
- **Terminal:** integrasi **xterm.js** penuh; resize; scrollback.
- **OIDC/SSO**, API keys, session management UI, 2FA **frontend** wiring (backend siap).
- **Docker management lanjut:** images/volumes/networks/compose, exec, registry.
- **Webhooks event-driven**, background **job queue** (BullMQ + Redis), retries.
- **Agent ringan** per server (opsional) untuk metric lebih halus tanpa SSH polling.
- **PostgreSQL**, RBAC granular per server/grup, audit export.
- **Packaging:** Dockerfile/Docker Compose resmi, systemd unit, Helm (lihat `docker/` roadmap).
- **Tests E2E**, integration test SSH (container test server), CI.
- `npm audit` menunjukkan beberapa *transitive* vulnerability pada tooling; tinjau sebelum production.

Lihat `AGENTS.md` untuk konvensi & catatan keamanan. Jalankan `npm test`.
