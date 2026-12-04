import type { DatabaseSync } from 'node:sqlite';
import { generateId, nowIso } from './db';

export interface AuditInput {
  userId?: string | null;
  userEmail?: string | null;
  action: string;
  target?: string | null;
  detail?: string | null;
  ip?: string | null;
}

export function recordAudit(db: DatabaseSync, input: AuditInput): void {
  db.prepare(
    `INSERT INTO audit (id, ts, user_id, user_email, action, target, detail, ip)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    generateId(),
    nowIso(),
    input.userId ?? null,
    input.userEmail ?? null,
    input.action,
    input.target ?? null,
    input.detail ?? null,
    input.ip ?? null
  );
}
