# Production readiness & accountability

FleetPanel adalah **verified MVP / scaffold**, bukan layanan production yang sudah diaudit. Dokumen ini jujur tentang apa yang sudah **dibuktikan** vs apa yang **masih harus**.

## Yang sudah diverifikasi di repo ini
- `npm run verify` → **clean → build → test → typecheck → `npm audit --audit-level=high`**.
- Build `tsc` + Vite; **11/11 test**; `node:test`; **0 known npm vulnerabilities** pada lockfile saat di-generate.
- **RBAC**, first-run admin, scrypt, HttpOnly session, **2FA/TOTP + backup codes**, **secret AES-256-GCM at-rest** (secret tidak dikembalikan API), **audit log**, **rate limiting** (login/register/2FA/exec), agentless SSH, systemd/Docker over SSH, monitoring `/proc`, WS terminal/logs.
- `.gitignore` mengecualikan `data/`, `secret.key`, `.env`, `node_modules`, `dist`. Tidak ada secret yang di-commit.

## Yang BELUM siap production (jujur)
- **Database:** SQLite `node:sqlite` (experimental) out-of-box. **PostgreSQL belum diimplementasi**; rekomendasi production PG + migration + backup. Layer DB disiapkan.
- **Backup/deploy:** **scaffolding**, bukan production-safe. Tidak ada restic/borg, encryption backup, offsite, retention, **restore verification**, job queue, rollback. `npm run verify` **tidak** menguji backup/restore.
- **CSRF hardening belum**; session `sameSite=lax`, API Bearer; **secure cookie flag** belum dipaksa di prod.
- **Rate limiting in-memory per-process**; multi-instance butuh **Redis**.
- **Notifikasi email/Telegram belum**; hanya webhook + console.
- **2FA frontend** hanya input kode login; setup/disable/backup di browser belum diwire (backend siap). **OIDC/SSO** belum.
- **Docker packaging** `docker/`, `docker-compose.yml` **scaffolding, belum diverifikasi** (tidak ada Docker di env).
- **SSH testing** tidak diuji terhadap server nyata di CI; target butuh Linux + systemd + Docker + least-privilege SSH.
- **Formal security audit** belum; `npm audit` bersih ≠ bebas kerentanan. **2FA/RBAC** tidak menggantikan TLS + secret management + monitoring.

## Sebelum push (checklist)
1. `npm run verify` hijau.
2. Tidak ada `data/`, `secret.key`, `.env`, `node_modules`, `dist` di diff.
3. `FLEETPANEL_SECRET_KEY` production di-set (jangan commit).
4. TLS + reverse proxy; panel tidak publik tanpa auth; IP allowlist/VPN.
5. Backup + restore test panel (DB + `secret.key` + config).

## Hardening sebelum production
PostgreSQL + migration; Redis rate limit; CSRF + secure cookies; 2FA frontend; production backup/restore + offsite; notifikasi; job queue; OIDC; Docker verified; audit; tests E2E + SSH integration; `npm audit` CI; SAST.
