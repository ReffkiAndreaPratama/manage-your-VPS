import type { FastifyInstance } from 'fastify';
import type { AuthType, ServerInput, ServerUpdate } from '@fleetpanel/shared';
import { getDb, generateId, nowIso } from '../db';
import { encryptNullable } from '../crypto';
import { requireAuth, requireOperator, requireAdmin, clientIp } from '../auth';
import { recordAudit } from '../audit';
import { runCommand } from '../ssh';
import { listServers, getServer, getServerRow, credsForRow, setServerStatus } from '../serverStore';
import { collectMetrics, storeMetric, recentMetrics, evaluateAlerts } from '../metrics';
import { rateLimit } from '../rateLimit';

function parseTags(input: unknown): string[] {
  if (Array.isArray(input)) return input.map((t) => String(t)).filter(Boolean);
  if (typeof input === 'string') return input.split(',').map((t) => t.trim()).filter(Boolean);
  return [];
}

export async function serverRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/servers', { preHandler: requireAuth }, async () => {
    return { servers: listServers(getDb()) };
  });

  app.post('/api/servers', { preHandler: requireOperator }, async (req, reply) => {
    const body = (req.body ?? {}) as Partial<ServerInput>;
    const name = String(body.name ?? '').trim();
    const host = String(body.host ?? '').trim();
    const username = String(body.username ?? '').trim();
    if (!name || !host || !username) return reply.code(400).send({ error: 'name, host and username are required' });

    const authType: AuthType = (body.authType as AuthType) ?? 'key';
    if (!['key', 'password', 'agent'].includes(authType)) return reply.code(400).send({ error: 'invalid authType' });

    const db = getDb();
    const id = generateId();
    const ts = nowIso();
    const secretEnc = authType === 'agent' ? null : encryptNullable(body.secret ?? null);
    const passphraseEnc = authType === 'key' ? encryptNullable(body.passphrase ?? null) : null;

    db.prepare(
      `INSERT INTO servers (id, name, host, port, username, auth_type, secret_enc, passphrase_enc, tags, grp, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unknown', ?, ?)`
    ).run(
      id, name, host, Number(body.port ?? 22), username, authType, secretEnc, passphraseEnc,
      JSON.stringify(parseTags(body.tags)), body.group ? String(body.group) : null, ts, ts
    );

    recordAudit(db, { userId: req.user?.id, userEmail: req.user?.email, action: 'server.create', target: id, detail: name, ip: clientIp(req) });
    return { server: getServer(db, id) };
  });

  app.get('/api/servers/:id', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const server = getServer(getDb(), id);
    if (!server) return reply.code(404).send({ error: 'not found' });
    return { server };
  });

  app.patch('/api/servers/:id', { preHandler: requireOperator }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as ServerUpdate;
    const db = getDb();
    const row = getServerRow(db, id);
    if (!row) return reply.code(404).send({ error: 'not found' });

    const authType = (body.authType ?? row.auth_type) as AuthType;
    const secretEnc = body.secret !== undefined
      ? (authType === 'agent' ? null : encryptNullable(body.secret || null))
      : row.secret_enc;
    const passphraseEnc = body.passphrase !== undefined
      ? encryptNullable(body.passphrase || null)
      : row.passphrase_enc;

    db.prepare(
      `UPDATE servers SET name=?, host=?, port=?, username=?, auth_type=?, secret_enc=?, passphrase_enc=?, tags=?, grp=?, status=?, updated_at=? WHERE id=?`
    ).run(
      body.name ?? row.name,
      body.host ?? row.host,
      body.port ?? row.port,
      body.username ?? row.username,
      authType,
      secretEnc,
      passphraseEnc,
      body.tags !== undefined ? JSON.stringify(parseTags(body.tags)) : row.tags,
      body.group !== undefined ? (body.group || null) : row.grp,
      body.status ?? row.status,
      nowIso(),
      id
    );

    recordAudit(db, { userId: req.user?.id, userEmail: req.user?.email, action: 'server.update', target: id, ip: clientIp(req) });
    return { server: getServer(db, id) };
  });

  app.delete('/api/servers/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const db = getDb();
    const row = getServerRow(db, id);
    if (!row) return reply.code(404).send({ error: 'not found' });
    db.prepare(`DELETE FROM servers WHERE id = ?`).run(id);
    recordAudit(db, { userId: req.user?.id, userEmail: req.user?.email, action: 'server.delete', target: id, detail: row.name, ip: clientIp(req) });
    return { ok: true };
  });

  // Test SSH connectivity.
  app.post('/api/servers/:id/test', { preHandler: requireOperator }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const db = getDb();
    const row = getServerRow(db, id);
    if (!row) return reply.code(404).send({ error: 'not found' });
    const creds = credsForRow(row);
    try {
      const result = await runCommand(creds, 'echo __fleetpanel_ok__', { timeoutMs: 15000 });
      const ok = result.code === 0 && result.stdout.includes('__fleetpanel_ok__');
      setServerStatus(db, id, ok ? 'online' : 'error', nowIso());
      return { ok, output: `${result.stdout}\n${result.stderr}`.trim() };
    } catch (err) {
      setServerStatus(db, id, 'offline');
      return { ok: false, error: (err as Error).message };
    }
  });

  // Run an arbitrary command over SSH (operator+). Audited.
  app.post('/api/servers/:id/exec', { preHandler: [requireOperator, rateLimit({ max: 30, windowMs: 60000, name: 'exec' })] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as { command?: string; timeoutMs?: number };
    const command = String(body.command ?? '').trim();
    if (!command) return reply.code(400).send({ error: 'command is required' });
    const db = getDb();
    const row = getServerRow(db, id);
    if (!row) return reply.code(404).send({ error: 'not found' });
    try {
      const result = await runCommand(credsForRow(row), command, { timeoutMs: body.timeoutMs });
      recordAudit(db, { userId: req.user?.id, userEmail: req.user?.email, action: 'server.exec', target: id, detail: command.slice(0, 500), ip: clientIp(req) });
      return { result };
    } catch (err) {
      recordAudit(db, { userId: req.user?.id, userEmail: req.user?.email, action: 'server.exec.error', target: id, detail: `${command.slice(0, 300)} :: ${(err as Error).message}`, ip: clientIp(req) });
      return reply.code(502).send({ error: (err as Error).message });
    }
  });

  // Metrics history.
  app.get('/api/servers/:id/metrics', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const q = req.query as { sinceMs?: string; limit?: string };
    const db = getDb();
    if (!getServerRow(db, id)) return reply.code(404).send({ error: 'not found' });
    const since = q.sinceMs ? Number(q.sinceMs) : undefined;
    const limit = q.limit ? Number(q.limit) : undefined;
    return { metrics: recentMetrics(db, id, since, limit) };
  });

  // Collect a live snapshot, store it, evaluate alerts.
  app.post('/api/servers/:id/metrics/collect', { preHandler: requireOperator }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const db = getDb();
    const row = getServerRow(db, id);
    if (!row) return reply.code(404).send({ error: 'not found' });
    try {
      const point = await collectMetrics(credsForRow(row));
      storeMetric(db, id, point);
      setServerStatus(db, id, 'online', nowIso());
      await evaluateAlerts(db, id, point);
      return { point };
    } catch (err) {
      setServerStatus(db, id, 'offline');
      return reply.code(502).send({ error: (err as Error).message });
    }
  });
}
