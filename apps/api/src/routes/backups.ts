import type { FastifyInstance } from 'fastify';
import type { BackupJob } from '@fleetpanel/shared';
import { getDb, generateId, nowIso } from '../db';
import { requireAuth, requireOperator, clientIp } from '../auth';
import { recordAudit } from '../audit';
import { getServerRow, credsForRow } from '../serverStore';
import { runCommand } from '../ssh';
import { shellQuote } from '../shell';

interface BackupRow {
  id: string; server_id: string; name: string; source_path: string; dest_path: string;
  schedule: string | null; enabled: number; last_run_at: string | null; last_status: string | null; created_at: string;
}

function toJob(r: BackupRow): BackupJob {
  return {
    id: r.id, serverId: r.server_id, name: r.name, sourcePath: r.source_path, destPath: r.dest_path,
    schedule: r.schedule, enabled: r.enabled === 1, lastRunAt: r.last_run_at, lastStatus: r.last_status, createdAt: r.created_at,
  };
}

export async function backupRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/backups', { preHandler: requireAuth }, async (req) => {
    const q = req.query as { serverId?: string };
    const db = getDb();
    const rows = q.serverId
      ? db.prepare(`SELECT * FROM backups WHERE server_id = ? ORDER BY created_at DESC`).all(q.serverId) as unknown as BackupRow[]
      : db.prepare(`SELECT * FROM backups ORDER BY created_at DESC`).all() as unknown as BackupRow[];
    return { backups: rows.map(toJob) };
  });

  app.post('/api/backups', { preHandler: requireOperator }, async (req, reply) => {
    const body = (req.body ?? {}) as Partial<BackupJob>;
    const serverId = String(body.serverId ?? '');
    const name = String(body.name ?? '').trim();
    const sourcePath = String(body.sourcePath ?? '').trim();
    const destPath = String(body.destPath ?? '').trim();
    if (!serverId || !name || !sourcePath || !destPath) return reply.code(400).send({ error: 'serverId, name, sourcePath, destPath are required' });
    const db = getDb();
    if (!getServerRow(db, serverId)) return reply.code(404).send({ error: 'server not found' });
    const id = generateId();
    db.prepare(
      `INSERT INTO backups (id, server_id, name, source_path, dest_path, schedule, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
    ).run(id, serverId, name, sourcePath, destPath, body.schedule ?? null, nowIso());
    return { backup: toJob(db.prepare(`SELECT * FROM backups WHERE id = ?`).get(id) as unknown as BackupRow) };
  });

  app.delete('/api/backups/:id', { preHandler: requireOperator }, async (req) => {
    const { id } = req.params as { id: string };
    getDb().prepare(`DELETE FROM backups WHERE id = ?`).run(id);
    return { ok: true };
  });

  // Run a backup now. NOTE: scaffolding - uses on-server tar to destPath.
  // Production should use restic/borg with encryption + offsite + retention + restore verification.
  app.post('/api/backups/:id/run', { preHandler: requireOperator }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const db = getDb();
    const job = db.prepare(`SELECT * FROM backups WHERE id = ?`).get(id) as unknown as BackupRow | undefined;
    if (!job) return reply.code(404).send({ error: 'not found' });
    const server = getServerRow(db, job.server_id);
    if (!server) return reply.code(404).send({ error: 'server not found' });

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const relSource = job.source_path.replace(/^\/+/, '');
    const archive = `${job.dest_path.replace(/\/+$/, '')}/${job.name}-${stamp}.tar.gz`;
    const cmd =
      `mkdir -p ${shellQuote(job.dest_path)} && ` +
      `tar -czf ${shellQuote(archive)} -C / ${shellQuote(relSource)}`;

    let status = 'success';
    let output = '';
    try {
      const result = await runCommand(credsForRow(server), cmd, { timeoutMs: 120000 });
      output = `${result.stdout}\n${result.stderr}`.trim();
      if (result.code !== 0) status = 'error';
    } catch (err) {
      status = 'error';
      output = (err as Error).message;
    }
    db.prepare(`UPDATE backups SET last_run_at = ?, last_status = ? WHERE id = ?`).run(nowIso(), status, id);
    recordAudit(db, { userId: req.user?.id, userEmail: req.user?.email, action: 'backup.run', target: id, detail: `${status} :: ${output.slice(0, 300)}`, ip: clientIp(req) });
    return { ok: status === 'success', status, output, archive };
  });
}
