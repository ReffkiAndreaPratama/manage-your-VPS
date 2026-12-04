import type { FastifyInstance } from 'fastify';
import { getDb } from '../db';
import { requireAuth } from '../auth';
import { getServerRow, credsForRow } from '../serverStore';
import { openShell } from '../ssh';

interface ClientMsg {
  type: 'input' | 'resize';
  data?: string;
  cols?: number;
  rows?: number;
}

export async function terminalRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/servers/:id/terminal', { websocket: true, preHandler: requireAuth }, (socket, req) => {
    const { id } = req.params as { id: string };
    const q = req.query as { cols?: string; rows?: string };
    const cols = q.cols ? Number(q.cols) : 80;
    const rows = q.rows ? Number(q.rows) : 24;
    const db = getDb();
    const row = getServerRow(db, id);
    if (!row) {
      socket.send(JSON.stringify({ type: 'error', message: 'not found' }));
      socket.close();
      return;
    }

    let shell: { write: (d: string) => void; resize: (c: number, r: number) => void; close: () => void } | null = null;
    let closed = false;

    openShell(
      credsForRow(row),
      (data) => { try { socket.send(JSON.stringify({ type: 'output', data })); } catch { /* noop */ } },
      () => { if (!closed) { closed = true; try { socket.close(); } catch { /* noop */ } } },
      cols,
      rows
    ).then((s) => {
      shell = s;
      try { socket.send(JSON.stringify({ type: 'ready' })); } catch { /* noop */ }
    }).catch((err) => {
      try { socket.send(JSON.stringify({ type: 'error', message: (err as Error).message })); } catch { /* noop */ }
      try { socket.close(); } catch { /* noop */ }
    });

    socket.on('message', (raw: Buffer) => {
      if (!shell) return;
      let msg: ClientMsg;
      try { msg = JSON.parse(raw.toString('utf8')) as ClientMsg; } catch { return; }
      if (msg.type === 'input' && typeof msg.data === 'string') shell.write(msg.data);
      else if (msg.type === 'resize') shell.resize(msg.cols ?? 80, msg.rows ?? 24);
    });

    socket.on('close', () => {
      closed = true;
      if (shell) shell.close();
    });
  });
}
