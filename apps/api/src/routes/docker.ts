import type { FastifyInstance } from 'fastify';
import { getDb } from '../db';
import { requireAuth, requireOperator, clientIp } from '../auth';
import { recordAudit } from '../audit';
import { getServerRow, credsForRow } from '../serverStore';
import { listContainers, containerAction, containerLogs, isContainerAction } from '../docker';

export async function dockerRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/servers/:id/docker/containers', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const db = getDb();
    const row = getServerRow(db, id);
    if (!row) return reply.code(404).send({ error: 'not found' });
    try {
      const containers = await listContainers(credsForRow(row));
      return { containers };
    } catch (err) {
      return reply.code(502).send({ error: (err as Error).message });
    }
  });

  app.post('/api/servers/:id/docker/containers/:cid/action', { preHandler: requireOperator }, async (req, reply) => {
    const { id, cid } = req.params as { id: string; cid: string };
    const body = (req.body ?? {}) as { action?: string };
    const action = String(body.action ?? '');
    if (!isContainerAction(action)) return reply.code(400).send({ error: 'invalid action' });
    const db = getDb();
    const row = getServerRow(db, id);
    if (!row) return reply.code(404).send({ error: 'not found' });
    try {
      const res = await containerAction(credsForRow(row), cid, action);
      recordAudit(db, { userId: req.user?.id, userEmail: req.user?.email, action: `docker.${action}`, target: `${id}:${cid}`, ip: clientIp(req) });
      return res;
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });

  app.get('/api/servers/:id/docker/containers/:cid/logs', { preHandler: requireAuth }, async (req, reply) => {
    const { id, cid } = req.params as { id: string; cid: string };
    const q = req.query as { tail?: string };
    const db = getDb();
    const row = getServerRow(db, id);
    if (!row) return reply.code(404).send({ error: 'not found' });
    try {
      const logs = await containerLogs(credsForRow(row), cid, q.tail ? Number(q.tail) : 200);
      return { logs };
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });
}
