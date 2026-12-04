import type { FastifyInstance } from 'fastify';
import { getDb } from '../db';
import { requireAdmin } from '../auth';
import type { AuditEntry } from '@fleetpanel/shared';

interface AuditRow {
  id: string; ts: string; user_id: string | null; user_email: string | null;
  action: string; target: string | null; detail: string | null; ip: string | null;
}

export async function auditRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/audit', { preHandler: requireAdmin }, async (req) => {
    const q = req.query as { limit?: string; action?: string };
    const limit = Math.max(1, Math.min(1000, q.limit ? Number(q.limit) : 200));
    const db = getDb();
    let rows: AuditRow[];
    if (q.action) {
      rows = db.prepare(`SELECT * FROM audit WHERE action = ? ORDER BY ts DESC LIMIT ?`).all(q.action, limit) as unknown as AuditRow[];
    } else {
      rows = db.prepare(`SELECT * FROM audit ORDER BY ts DESC LIMIT ?`).all(limit) as unknown as AuditRow[];
    }
    const entries: AuditEntry[] = rows.map((r) => ({
      id: r.id, ts: r.ts, userId: r.user_id, userEmail: r.user_email,
      action: r.action, target: r.target, detail: r.detail, ip: r.ip,
    }));
    return { entries };
  });
}
