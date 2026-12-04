import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Role } from '@fleetpanel/shared';
import { getDb, nowIso } from './db';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export const SESSION_COOKIE = 'fleetpanel_session';
export const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

declare module 'fastify' {
  interface FastifyRequest {
    user?: AuthUser;
  }
}

interface SessionRow {
  id: string;
  user_id: string;
  expires_at: string;
}
interface UserRow {
  id: string;
  email: string;
  name: string;
  role: string;
}

export function createSession(userId: string): { id: string; expiresAt: string } {
  const db = getDb();
  const id = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  db.prepare(
    `INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)`
  ).run(id, userId, expiresAt, nowIso());
  return { id, expiresAt };
}

export function destroySession(sessionId: string): void {
  const db = getDb();
  db.prepare(`DELETE FROM sessions WHERE id = ?`).run(sessionId);
}

export function loadUserForSession(sessionId: string): AuthUser | null {
  const db = getDb();
  const session = db
    .prepare(`SELECT id, user_id, expires_at FROM sessions WHERE id = ?`)
    .get(sessionId) as unknown as SessionRow | undefined;
  if (!session) return null;
  if (new Date(session.expires_at).getTime() < Date.now()) {
    db.prepare(`DELETE FROM sessions WHERE id = ?`).run(sessionId);
    return null;
  }
  const user = db
    .prepare(`SELECT id, email, name, role FROM users WHERE id = ?`)
    .get(session.user_id) as unknown as UserRow | undefined;
  if (!user) return null;
  return { id: user.id, email: user.email, name: user.name, role: user.role as Role };
}

function getSessionIdFromRequest(req: FastifyRequest): string | null {
  const cookies = (req as FastifyRequest & { cookies?: Record<string, string> }).cookies;
  if (cookies && cookies[SESSION_COOKIE]) return cookies[SESSION_COOKIE];
  // Also allow Authorization: Bearer <sessionId> for API clients / WebSocket.
  const auth = req.headers['authorization'];
  if (auth && auth.startsWith('Bearer ')) return auth.slice('Bearer '.length).trim();
  // And a ?token= query param for WebSocket connections.
  const q = (req.query as Record<string, unknown> | undefined)?.['token'];
  if (typeof q === 'string') return q;
  return null;
}

export async function requireAuth(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const sessionId = getSessionIdFromRequest(req);
  const user = sessionId ? loadUserForSession(sessionId) : null;
  if (!user) {
    await reply.code(401).send({ error: 'unauthorized' });
    return;
  }
  req.user = user;
}

export function requireRole(...roles: Role[]) {
  return async function (req: FastifyRequest, reply: FastifyReply): Promise<void> {
    const sessionId = getSessionIdFromRequest(req);
    const user = sessionId ? loadUserForSession(sessionId) : null;
    if (!user) {
      await reply.code(401).send({ error: 'unauthorized' });
      return;
    }
    if (!roles.includes(user.role)) {
      await reply.code(403).send({ error: 'forbidden', requiredRoles: roles });
      return;
    }
    req.user = user;
  };
}

export const requireAdmin = requireRole('admin');
export const requireOperator = requireRole('admin', 'operator');

export function clientIp(req: FastifyRequest): string | null {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) return fwd.split(',')[0].trim();
  return req.ip ?? null;
}
