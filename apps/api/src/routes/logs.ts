import type { FastifyInstance } from 'fastify';
import { getDb } from '../db';
import { requireAuth } from '../auth';
import { getServerRow, credsForRow } from '../serverStore';
import { readLog, streamLog } from '../logs';
import type { LogSource } from '../logs';

function parseSource(q: Record<string, unknown>): LogSource {
  const kind = String(q['kind'] ?? 'journalctl');
  if (kind === 'file') return { kind: 'file', path: String(q['path'] ?? '/var/log/syslog') };
  if (kind === 'docker') return { kind: 'docker', container: String(q['container'] ?? '') };
  const unit = q['unit'] ? String(q['unit']) : undefined;
  return { kind: 'journalctl', unit };
}

export async function logRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/servers/:id/logs', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const q = req.query as Record<string, unknown>;
    const db = getDb();
    const row = getServerRow(db, id);
    if (!row) return reply.code(404).send({ error: 'not found' });
    const lines = q['lines'] ? Number(q['lines']) : 200;
    try {
      const logs = await readLog(credsForRow(row), parseSource(q), lines);
      return { logs };
    } catch (err) {
      return reply.code(502).send({ error: (err as Error).message });
    }
  });

  app.get('/api/servers/:id/logs/stream', { websocket: true, preHandler: requireAuth }, (socket, req) => {
    const { id } = req.params as { id: string };
    const q = req.query as Record<string, unknown>;
    const db = getDb();
    const row = getServerRow(db, id);
    if (!row) {
      socket.send(JSON.stringify({ type: 'error', message: 'not found' }));
      socket.close();
      return;
    }
    let handle: { stop: () => void } | null = null;
    streamLog(credsForRow(row), parseSource(q), (chunk) => {
      try { socket.send(JSON.stringify({ type: 'output', data: chunk })); } catch { /* noop */ }
    }).then((h) => { handle = h; }).catch((err) => {
      try { socket.send(JSON.stringify({ type: 'error', message: (err as Error).message })); } catch { /* noop */ }
    });
    socket.on('close', () => { if (handle) handle.stop(); });
    socket.on('message', () => { /* no client->server messages for log streaming */ });
  });
}
