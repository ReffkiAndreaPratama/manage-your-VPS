import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { LoginInput, Role, UserInput } from '@fleetpanel/shared';
import { getDb, generateId, nowIso } from '../db';
import { hashPassword, verifyPassword, encryptNullable, decryptNullable } from '../crypto';
import {
  SESSION_COOKIE,
  clientIp,
  createSession,
  destroySession,
  requireAuth,
  requireAdmin,
} from '../auth';
import { recordAudit } from '../audit';
import { rateLimit } from '../rateLimit';
import { generateTotpSecret, otpauthUrl, verifyTotp, generateBackupCodes, hashBackupCode } from '../totp';

interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  role: string;
  totp_secret: string | null;
  totp_enabled: number;
  created_at: string;
}

function publicUser(u: UserRow) {
  return { id: u.id, email: u.email, name: u.name, role: u.role as Role, createdAt: u.created_at };
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  // First-run: create initial admin. After that, admin creates users via /api/users.
  app.post('/api/auth/register', { preHandler: rateLimit({ max: 3, windowMs: 60000, name: 'register' }) }, async (req, reply) => {
    const body = (req.body ?? {}) as Partial<UserInput>;
    const db = getDb();
    const countRow = db.prepare(`SELECT COUNT(*) as c FROM users`).get() as { c: number };
    const isFirst = countRow.c === 0;

    if (!isFirst) {
      // Require an authenticated admin to register additional users here.
      // (Prefer POST /api/users.) We simply reject to keep this route first-run only.
      return reply.code(403).send({ error: 'registration disabled; ask an admin to create your account' });
    }

    const email = String(body.email ?? '').trim().toLowerCase();
    const name = String(body.name ?? '').trim() || email;
    const password = String(body.password ?? '');
    if (!email || !password) return reply.code(400).send({ error: 'email and password are required' });
    if (password.length < 8) return reply.code(400).send({ error: 'password must be at least 8 characters' });

    const id = generateId();
    db.prepare(
      `INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, 'admin', ?)`
    ).run(id, email, name, hashPassword(password), nowIso());

    recordAudit(db, { userId: id, userEmail: email, action: 'user.register', target: id, ip: clientIp(req) });

    const session = createSession(id);
    reply.setCookie(SESSION_COOKIE, session.id, { httpOnly: true, sameSite: 'lax', path: '/' });
    return { user: { id, email, name, role: 'admin' as Role }, token: session.id };
  });

  app.post('/api/auth/login', { preHandler: rateLimit({ max: 5, windowMs: 60000, name: 'login' }) }, async (req, reply) => {
    const body = (req.body ?? {}) as Partial<LoginInput>;
    const email = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');
    const db = getDb();
    const user = db.prepare(`SELECT * FROM users WHERE email = ?`).get(email) as UserRow | undefined;
    if (!user || !verifyPassword(password, user.password_hash)) {
      recordAudit(db, { userEmail: email, action: 'auth.login.failed', ip: clientIp(req) });
      return reply.code(401).send({ error: 'invalid email or password' });
    }

    // Two-factor authentication.
    if (user.totp_enabled === 1) {
      const body2fa = body as Partial<LoginInput> & { totp?: string; backupCode?: string };
      const secret = decryptNullable(user.totp_secret) ?? '';
      const totpToken = String(body2fa.totp ?? '').trim();
      const backup = String(body2fa.backupCode ?? '').trim();
      let ok = false;
      if (totpToken && verifyTotp(secret, totpToken)) ok = true;
      if (!ok && backup) ok = consumeBackupCode(db, user.id, backup);
      if (!ok) {
        recordAudit(db, { userId: user.id, userEmail: user.email, action: 'auth.login.2fa_failed', ip: clientIp(req) });
        return reply.code(401).send({ error: '2fa required or invalid', twoFactorRequired: true });
      }
    }

    const session = createSession(user.id);
    recordAudit(db, { userId: user.id, userEmail: user.email, action: 'auth.login', ip: clientIp(req) });
    reply.setCookie(SESSION_COOKIE, session.id, { httpOnly: true, sameSite: 'lax', path: '/' });
    return { user: publicUser(user), token: session.id };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const cookies = (req as unknown as { cookies?: Record<string, string> }).cookies ?? {};
    const sessionId = cookies[SESSION_COOKIE];
    if (sessionId) destroySession(sessionId);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/me', { preHandler: requireAuth }, async (req) => {
    return { user: req.user };
  });

  // Admin: create a user explicitly.
  app.post('/api/users', { preHandler: requireAdmin }, async (req, reply) => {
    const body = (req.body ?? {}) as Partial<UserInput>;
    const email = String(body.email ?? '').trim().toLowerCase();
    const name = String(body.name ?? '').trim() || email;
    const password = String(body.password ?? '');
    const role: Role = (body.role as Role) ?? 'viewer';
    if (!email || !password) return reply.code(400).send({ error: 'email and password are required' });
    if (password.length < 8) return reply.code(400).send({ error: 'password must be at least 8 characters' });
    if (!['admin', 'operator', 'viewer'].includes(role)) return reply.code(400).send({ error: 'invalid role' });

    const db = getDb();
    const existing = db.prepare(`SELECT id FROM users WHERE email = ?`).get(email);
    if (existing) return reply.code(409).send({ error: 'email already exists' });

    const id = generateId();
    db.prepare(
      `INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)`
    ).run(id, email, name, hashPassword(password), role, nowIso());
    recordAudit(db, { userId: req.user?.id, userEmail: req.user?.email, action: 'user.create', target: id, detail: email, ip: clientIp(req) });
    return { user: { id, email, name, role, createdAt: nowIso() } };
  });

  app.get('/api/users', { preHandler: requireAdmin }, async () => {
    const db = getDb();
    const rows = db.prepare(`SELECT id, email, name, role, created_at FROM users ORDER BY created_at ASC`).all() as unknown as Array<UserRow>;
    return { users: rows.map(publicUser) };
  });

  // ---------------- Two-factor authentication (TOTP) ----------------

  app.get('/api/auth/2fa/status', { preHandler: requireAuth }, async (req) => {
    const db = getDb();
    const row = db.prepare(`SELECT totp_enabled FROM users WHERE id = ?`).get(req.user!.id) as { totp_enabled: number } | undefined;
    return { enabled: row?.totp_enabled === 1 };
  });

  // Start setup: generate secret, store (not yet enabled), return otpauth URL.
  app.post('/api/auth/2fa/setup', { preHandler: [requireAuth, rateLimit({ max: 5, windowMs: 60000, name: '2fa-setup' })] }, async (req) => {
    const db = getDb();
    const secret = generateTotpSecret();
    db.prepare(`UPDATE users SET totp_secret = ?, totp_enabled = 0 WHERE id = ?`).run(encryptNullable(secret), req.user!.id);
    recordAudit(db, { userId: req.user!.id, userEmail: req.user!.email, action: '2fa.setup', ip: clientIp(req) });
    return { secret, otpauthUrl: otpauthUrl(secret, req.user!.email) };
  });

  // Confirm with a code -> enable + issue backup codes (shown once).
  app.post('/api/auth/2fa/enable', { preHandler: [requireAuth, rateLimit({ max: 5, windowMs: 60000, name: '2fa-enable' })] }, async (req, reply) => {
    const body = (req.body ?? {}) as { code?: string };
    const db = getDb();
    const row = db.prepare(`SELECT totp_secret FROM users WHERE id = ?`).get(req.user!.id) as { totp_secret: string | null } | undefined;
    const secret = decryptNullable(row?.totp_secret) ?? '';
    if (!secret) return reply.code(400).send({ error: '2fa setup not started' });
    if (!verifyTotp(secret, String(body.code ?? '').trim())) return reply.code(400).send({ error: 'invalid code' });

    db.prepare(`UPDATE users SET totp_enabled = 1 WHERE id = ?`).run(req.user!.id);
    db.prepare(`DELETE FROM totp_backup_codes WHERE user_id = ?`).run(req.user!.id);
    const backupCodes = generateBackupCodes();
    for (const code of backupCodes) {
      db.prepare(`INSERT INTO totp_backup_codes (id, user_id, code_hash, used) VALUES (?, ?, ?, 0)`).run(generateId(), req.user!.id, hashBackupCode(code));
    }
    recordAudit(db, { userId: req.user!.id, userEmail: req.user!.email, action: '2fa.enabled', ip: clientIp(req) });
    return { ok: true, backupCodes };
  });

  // Disable: require a valid TOTP or backup code.
  app.post('/api/auth/2fa/disable', { preHandler: [requireAuth, rateLimit({ max: 5, windowMs: 60000, name: '2fa-disable' })] }, async (req, reply) => {
    const body = (req.body ?? {}) as { code?: string; backupCode?: string };
    const db = getDb();
    const row = db.prepare(`SELECT totp_secret, totp_enabled FROM users WHERE id = ?`).get(req.user!.id) as { totp_secret: string | null; totp_enabled: number } | undefined;
    if (row?.totp_enabled !== 1) return { ok: true };
    const secret = decryptNullable(row?.totp_secret) ?? '';
    let ok = false;
    const code = String(body.code ?? '').trim();
    const backup = String(body.backupCode ?? '').trim();
    if (code && verifyTotp(secret, code)) ok = true;
    if (!ok && backup) ok = consumeBackupCode(db, req.user!.id, backup);
    if (!ok) return reply.code(401).send({ error: 'invalid code' });

    db.prepare(`UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?`).run(req.user!.id);
    db.prepare(`DELETE FROM totp_backup_codes WHERE user_id = ?`).run(req.user!.id);
    recordAudit(db, { userId: req.user!.id, userEmail: req.user!.email, action: '2fa.disabled', ip: clientIp(req) });
    return { ok: true };
  });
}

function consumeBackupCode(db: ReturnType<typeof getDb>, userId: string, code: string): boolean {
  const target = hashBackupCode(code);
  const rows = db.prepare(`SELECT id, code_hash FROM totp_backup_codes WHERE user_id = ? AND used = 0`).all(userId) as Array<{ id: string; code_hash: string }>;
  for (const r of rows) {
    if (r.code_hash.length === target.length && crypto.timingSafeEqual(Buffer.from(r.code_hash, 'hex'), Buffer.from(target, 'hex'))) {
      db.prepare(`UPDATE totp_backup_codes SET used = 1 WHERE id = ?`).run(r.id);
      return true;
    }
  }
  return false;
}
