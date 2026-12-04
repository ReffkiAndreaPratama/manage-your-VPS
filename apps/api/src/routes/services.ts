import type { FastifyInstance } from 'fastify';
import { getDb } from '../db';
import { requireAuth, requireOperator, clientIp } from '../auth';
import { recordAudit } from '../audit';
import { getServerRow, credsForRow } from '../serverStore';
import { listServices, serviceAction, serviceStatus, isServiceAction } from '../services';

export async function serviceRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/servers/:id/services', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const db = getDb();
    const row = getServerRow(db, id);
    if (!row) return reply.code(404).send({ error: 'not found' });
    try {
      const services = await listServices(credsForRow(row));
      return { services };
    } catch (err) {
      return reply.code(502).send({ error: (err as Error).message });
    }
  });

  app.get('/api/servers/:id/services/:name/status', { preHandler: requireAuth }, async (req, reply) => {
    const { id, name } = req.params as { id: string; name: string };
    const db = getDb();
    const row = getServerRow(db, id);
    if (!row) return reply.code(404).send({ error: 'not found' });
    try {
      const status = await serviceStatus(credsForRow(row), name);
      return { status };
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });

  app.post('/api/servers/:id/services/:name/action', { preHandler: requireOperator }, async (req, reply) => {
    const { id, name } = req.params as { id: string; name: string };
    const body = (req.body ?? {}) as { action?: string };
    const action = String(body.action ?? '');
    if (!isServiceAction(action)) return reply.code(400).send({ error: 'invalid action' });
    const db = getDb();
    const row = getServerRow(db, id);
    if (!row) return reply.code(404).send({ error: 'not found' });
    try {
      const res = await serviceAction(credsForRow(row), name, action);
      recordAudit(db, { userId: req.user?.id, userEmail: req.user?.email, action: `service.${action}`, target: `${id}:${name}`, ip: clientIp(req) });
      return res;
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });
}
