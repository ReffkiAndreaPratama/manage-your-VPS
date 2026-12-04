import type { FastifyInstance } from 'fastify';
import type { Deployment } from '@fleetpanel/shared';
import { getDb, generateId, nowIso } from '../db';
import { requireAuth, requireOperator, clientIp } from '../auth';
import { recordAudit } from '../audit';
import { getServerRow, credsForRow } from '../serverStore';
import { runCommand } from '../ssh';
import { shellQuote, isSafeServiceName } from '../shell';

interface DeployRow {
  id: string; server_id: string; name: string; repo_url: string | null; branch: string;
  target_path: string; service_name: string | null; last_run_at: string | null; last_status: string | null; created_at: string;
}

function toDeploy(r: DeployRow): Deployment {
  return {
    id: r.id, serverId: r.server_id, name: r.name, repoUrl: r.repo_url, branch: r.branch,
    targetPath: r.target_path, serviceName: r.service_name, lastRunAt: r.last_run_at, lastStatus: r.last_status, createdAt: r.created_at,
  };
}

export async function deployRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/deployments', { preHandler: requireAuth }, async (req) => {
    const q = req.query as { serverId?: string };
    const db = getDb();
    const rows = q.serverId
      ? db.prepare(`SELECT * FROM deployments WHERE server_id = ? ORDER BY created_at DESC`).all(q.serverId) as unknown as DeployRow[]
      : db.prepare(`SELECT * FROM deployments ORDER BY created_at DESC`).all() as unknown as DeployRow[];
    return { deployments: rows.map(toDeploy) };
  });

  app.post('/api/deployments', { preHandler: requireOperator }, async (req, reply) => {
    const body = (req.body ?? {}) as Partial<Deployment>;
    const serverId = String(body.serverId ?? '');
    const name = String(body.name ?? '').trim();
    const targetPath = String(body.targetPath ?? '').trim();
    if (!serverId || !name || !targetPath) return reply.code(400).send({ error: 'serverId, name, targetPath are required' });
    const db = getDb();
    if (!getServerRow(db, serverId)) return reply.code(404).send({ error: 'server not found' });
    const id = generateId();
    db.prepare(
      `INSERT INTO deployments (id, server_id, name, repo_url, branch, target_path, service_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, serverId, name, body.repoUrl ?? null, body.branch ?? 'main', targetPath, body.serviceName ?? null, nowIso());
    return { deployment: toDeploy(db.prepare(`SELECT * FROM deployments WHERE id = ?`).get(id) as unknown as DeployRow) };
  });

  app.delete('/api/deployments/:id', { preHandler: requireOperator }, async (req) => {
    const { id } = req.params as { id: string };
    getDb().prepare(`DELETE FROM deployments WHERE id = ?`).run(id);
    return { ok: true };
  });

  // Run deployment. NOTE: scaffolding - git pull + optional systemd restart.
  app.post('/api/deployments/:id/run', { preHandler: requireOperator }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const db = getDb();
    const dep = db.prepare(`SELECT * FROM deployments WHERE id = ?`).get(id) as unknown as DeployRow | undefined;
    if (!dep) return reply.code(404).send({ error: 'not found' });
    const server = getServerRow(db, dep.server_id);
    if (!server) return reply.code(404).send({ error: 'server not found' });

    const target = shellQuote(dep.target_path);
    const branch = shellQuote(dep.branch);
    let cmd = `cd ${target} && git fetch --all && git reset --hard origin/${branch}`;
    if (dep.service_name) {
      if (!isSafeServiceName(dep.service_name)) return reply.code(400).send({ error: 'invalid service name' });
      cmd += ` && systemctl restart ${dep.service_name}`;
    }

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
    db.prepare(`UPDATE deployments SET last_run_at = ?, last_status = ? WHERE id = ?`).run(nowIso(), status, id);
    recordAudit(db, { userId: req.user?.id, userEmail: req.user?.email, action: 'deployment.run', target: id, detail: `${status} :: ${output.slice(0, 300)}`, ip: clientIp(req) });
    return { ok: status === 'success', status, output };
  });
}
