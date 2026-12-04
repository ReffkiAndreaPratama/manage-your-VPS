import type { DatabaseSync } from 'node:sqlite';
import { listServers, getServerRow, credsForRow, setServerStatus } from './serverStore';
import { collectMetrics, storeMetric, evaluateAlerts } from './metrics';
import { nowIso } from './db';

export interface Scheduler { stop: () => void }

/** Periodically collect metrics from all servers. Disabled when intervalMs <= 0. */
export function startMetricsScheduler(db: DatabaseSync, intervalMs: number): Scheduler {
  if (intervalMs <= 0) return { stop: () => { /* noop */ } };

  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      for (const server of listServers(db)) {
        try {
          const row = getServerRow(db, server.id);
          if (!row) continue;
          const point = await collectMetrics(credsForRow(row));
          storeMetric(db, server.id, point);
          setServerStatus(db, server.id, 'online', nowIso());
          await evaluateAlerts(db, server.id, point);
        } catch {
          setServerStatus(db, server.id, 'offline');
        }
      }
    } finally {
      running = false;
    }
  };

  const handle = setInterval(() => { void tick(); }, intervalMs);
  // Kick off once shortly after start.
  const initial = setTimeout(() => { void tick(); }, 1000);
  return {
    stop: () => { clearInterval(handle); clearTimeout(initial); },
  };
}
