import path from 'node:path';
import fs from 'node:fs';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import websocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import { authRoutes } from './routes/auth';
import { serverRoutes } from './routes/servers';
import { serviceRoutes } from './routes/services';
import { dockerRoutes } from './routes/docker';
import { logRoutes } from './routes/logs';
import { terminalRoutes } from './routes/terminal';
import { auditRoutes } from './routes/audit';
import { alertRoutes } from './routes/alerts';
import { backupRoutes } from './routes/backups';
import { deployRoutes } from './routes/deploy';

export async function buildServer(): Promise<FastifyInstance> {
  const app = Fastify({ logger: process.env.FLEETPANEL_LOG === '1' });

  await app.register(cookie);
  await app.register(websocket);

  app.get('/api/health', async () => ({ ok: true, name: 'fleetpanel', ts: new Date().toISOString() }));

  await app.register(authRoutes);
  await app.register(serverRoutes);
  await app.register(serviceRoutes);
  await app.register(dockerRoutes);
  await app.register(logRoutes);
  await app.register(terminalRoutes);
  await app.register(auditRoutes);
  await app.register(alertRoutes);
  await app.register(backupRoutes);
  await app.register(deployRoutes);

  // Serve built frontend if present.
  const webDist = process.env.FLEETPANEL_WEB_DIST || path.resolve(__dirname, '../../web/dist');
  if (fs.existsSync(webDist)) {
    await app.register(fastifyStatic, { root: webDist, prefix: '/' });
    // SPA fallback for non-API GET routes.
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/api/') && !req.url.startsWith('/api')) {
        return reply.sendFile('index.html');
      }
      return reply.code(404).send({ error: 'not found' });
    });
  } else {
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.url.startsWith('/api')) return reply.code(404).send({ error: 'not found' });
      return reply.code(404).send({ error: 'not found (web build not found; run npm run build -w @fleetpanel/web)' });
    });
  }

  return app;
}
