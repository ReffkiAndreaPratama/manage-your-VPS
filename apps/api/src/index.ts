import { getDb } from './db';
import { buildServer } from './server';
import { startMetricsScheduler } from './metricsScheduler';

async function main(): Promise<void> {
  const db = getDb();
  const app = await buildServer();

  const host = process.env.FLEETPANEL_HOST || '0.0.0.0';
  const port = Number(process.env.FLEETPANEL_PORT || process.env.PORT || 3000);
  const metricsIntervalMs = Number(process.env.FLEETPANEL_METRICS_INTERVAL_MS ?? 60000);

  const scheduler = startMetricsScheduler(db, metricsIntervalMs);

  const shutdown = async () => {
    scheduler.stop();
    try { await app.close(); } catch { /* noop */ }
    process.exit(0);
  };
  process.on('SIGINT', () => { void shutdown(); });
  process.on('SIGTERM', () => { void shutdown(); });

  await app.listen({ host, port });
  app.log.info(`FleetPanel API listening on http://${host}:${port}`);
  console.log(`FleetPanel API listening on http://${host}:${port}`);
}

main().catch((err) => {
  console.error('Failed to start FleetPanel API:', err);
  process.exit(1);
});
