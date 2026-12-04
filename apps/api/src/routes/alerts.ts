import type { FastifyInstance } from 'fastify';
import type { AlertOp, AlertRule } from '@fleetpanel/shared';
import { getDb, generateId, nowIso } from '../db';
import { requireAuth, requireOperator } from '../auth';

interface RuleRow {
  id: string; server_id: string | null; metric: string; op: string; threshold: number;
  severity: string; channel: string | null; enabled: number; created_at: string;
}

function toRule(r: RuleRow): AlertRule {
  return {
    id: r.id, serverId: r.server_id, metric: r.metric, op: r.op as AlertOp,
    threshold: r.threshold, severity: r.severity, channel: r.channel, enabled: r.enabled === 1, createdAt: r.created_at,
  };
}

interface EventRow {
  id: string; rule_id: string | null; server_id: string | null; metric: string;
  value: number; ts: string; message: string; notified: number;
}

export async function alertRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/alerts/rules', { preHandler: requireAuth }, async () => {
    const rows = getDb().prepare(`SELECT * FROM alert_rules ORDER BY created_at DESC`).all() as unknown as RuleRow[];
    return { rules: rows.map(toRule) };
  });

  app.post('/api/alerts/rules', { preHandler: requireOperator }, async (req, reply) => {
    const body = (req.body ?? {}) as Partial<AlertRule>;
    const metric = String(body.metric ?? '').trim();
    if (!metric) return reply.code(400).send({ error: 'metric is required' });
    const op = (body.op ?? 'gt') as AlertOp;
    if (!['gt', 'lt', 'eq'].includes(op)) return reply.code(400).send({ error: 'invalid op' });
    const threshold = Number(body.threshold ?? 0);
    if (!Number.isFinite(threshold)) return reply.code(400).send({ error: 'invalid threshold' });
    const id = generateId();
    getDb().prepare(
      `INSERT INTO alert_rules (id, server_id, metric, op, threshold, severity, channel, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, body.serverId ?? null, metric, op, threshold, body.severity ?? 'warning', body.channel ?? null, body.enabled === false ? 0 : 1, nowIso());
    return { rule: toRule(getDb().prepare(`SELECT * FROM alert_rules WHERE id = ?`).get(id) as unknown as RuleRow) };
  });

  app.patch('/api/alerts/rules/:id', { preHandler: requireOperator }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as Partial<AlertRule>;
    const db = getDb();
    const row = db.prepare(`SELECT * FROM alert_rules WHERE id = ?`).get(id) as unknown as RuleRow | undefined;
    if (!row) return reply.code(404).send({ error: 'not found' });
    db.prepare(
      `UPDATE alert_rules SET server_id=?, metric=?, op=?, threshold=?, severity=?, channel=?, enabled=? WHERE id=?`
    ).run(
      body.serverId !== undefined ? body.serverId : row.server_id,
      body.metric ?? row.metric,
      body.op ?? row.op,
      body.threshold !== undefined ? Number(body.threshold) : row.threshold,
      body.severity ?? row.severity,
      body.channel !== undefined ? body.channel : row.channel,
      body.enabled !== undefined ? (body.enabled ? 1 : 0) : row.enabled,
      id
    );
    return { rule: toRule(db.prepare(`SELECT * FROM alert_rules WHERE id = ?`).get(id) as unknown as RuleRow) };
  });

  app.delete('/api/alerts/rules/:id', { preHandler: requireOperator }, async (req) => {
    const { id } = req.params as { id: string };
    getDb().prepare(`DELETE FROM alert_rules WHERE id = ?`).run(id);
    return { ok: true };
  });

  app.get('/api/alerts/events', { preHandler: requireAuth }, async (req) => {
    const q = req.query as { limit?: string };
    const limit = Math.max(1, Math.min(1000, q.limit ? Number(q.limit) : 200));
    const rows = getDb().prepare(`SELECT * FROM alert_events ORDER BY ts DESC LIMIT ?`).all(limit) as unknown as EventRow[];
    return { events: rows };
  });
}
