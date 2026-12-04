# Security Policy

## Status
FleetPanel adalah **MVP/scaffold**, belum diaudit keamanan formal. **Jangan** ekspose ke internet publik tanpa hardening.

## Keamanan terimplementasi
- RBAC `admin`/`operator`/`viewer`.
- Password hashing scrypt; session HttpOnly; first-run admin; admin-managed users.
- Secret SSH key/password **AES-256-GCM at-rest**; key dari `FLEETPANEL_SECRET_KEY` atau `data/secret.key` (0600); secret tidak dikembalikan API/di-log.
- Input validation + shell quoting + allowed actions.
- Audit log.
- Rekomendasi: TLS, reverse proxy, IP allowlist/VPN, least-privilege SSH, Docker over SSH, secret rotation, backup/restore.

## Terimplementasi
- **2FA/TOTP** (RFC 6238) + hashed single-use backup codes; 2FA secret terenkripsi at-rest; audit 2FA events.
- **Rate limiting** in-memory untuk login/register/2FA/exec (`429`, `Retry-After`); *per-process* (Redis untuk multi-instance).

## Belum
- OIDC/SSO, API key rotation, session UI, granular per-server RBAC, CSRF hardening, formal audit, SAST/DAST, dependency audit clean.

## Melaporkan kerentanan
Buka issue privat / hubungi maintainer. Jangan posting detail publik sebelum diperbaiki.
