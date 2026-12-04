import type { DatabaseSync } from 'node:sqlite';
import type { MetricPoint } from '@fleetpanel/shared';
import { runCommand } from './ssh';
import type { SshCreds } from './ssh';
import { generateId, nowIso } from './db';
import { sendNotification } from './notify';

const REMOTE_METRICS_SCRIPT = `
A=$(head -n 1 /proc/stat)
sleep 0.2
B=$(head -n 1 /proc/stat)
CPU=$(printf '%s\\n%s\\n' "$A" "$B" | awk 'NR==1{for(i=2;i<=NF;i++)t1+=$i;i1=$5+$6}NR==2{for(i=2;i<=NF;i++)t2+=$i;i2=$5+$6}END{d=t2-t1;if(d>0)printf "%.2f",100*(1-(i2-i1)/d);else printf "0"}')
MEM_TOTAL_KB=$(awk '/^MemTotal:/{print $2}' /proc/meminfo)
MEM_AVAIL_KB=$(awk '/^MemAvailable:/{print $2}' /proc/meminfo)
[ -n "$MEM_AVAIL_KB" ] || MEM_AVAIL_KB=$(awk '/^MemFree:/{print $2}' /proc/meminfo)
[ -n "$MEM_AVAIL_KB" ] || MEM_AVAIL_KB=0
MEM_TOTAL_KB=\${MEM_TOTAL_KB:-0}
MEM_USED_KB=$((MEM_TOTAL_KB - MEM_AVAIL_KB))
DISK=$(df -Pk / 2>/dev/null | awk 'NR==2{print $3, $2}')
DISK_USED_KB=$(printf '%s' "$DISK" | awk '{print $1+0}')
DISK_TOTAL_KB=$(printf '%s' "$DISK" | awk '{print $2+0}')
LOAD1=$(awk '{print $1}' /proc/loadavg 2>/dev/null || echo 0)
UPTIME=$(awk '{print $1}' /proc/uptime 2>/dev/null || echo 0)
echo "cpu=$CPU"
echo "mem_total_kb=$MEM_TOTAL_KB"
echo "mem_used_kb=$MEM_USED_KB"
echo "disk_used_kb=$DISK_USED_KB"
echo "disk_total_kb=$DISK_TOTAL_KB"
echo "load1=$LOAD1"
echo "uptime=$UPTIME"
`.trim();

function parseKeyValues(text: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const line of text.split('\n')) {
    const idx = line.indexOf('=');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const value = Number(line.slice(idx + 1).trim());
    if (key && Number.isFinite(value)) out[key] = value;
  }
  return out;
}

/** Collect a metric snapshot from a Linux server over SSH. */
export async function collectMetrics(creds: SshCreds): Promise<MetricPoint> {
  const result = await runCommand(creds, REMOTE_METRICS_SCRIPT, { timeoutMs: 20000 });
  const kv = parseKeyValues(result.stdout);
  const memTotalMb = (kv['mem_total_kb'] ?? 0) / 1024;
  const memUsedMb = (kv['mem_used_kb'] ?? 0) / 1024;
  const diskTotalGb = (kv['disk_total_kb'] ?? 0) / 1024 / 1024;
  const diskUsedGb = (kv['disk_used_kb'] ?? 0) / 1024 / 1024;
  return {
    ts: Date.now(),
    cpuPercent: kv['cpu'] ?? 0,
    memUsedMb: round1(memUsedMb),
    memTotalMb: round1(memTotalMb),
    memPercent: memTotalMb > 0 ? round1((memUsedMb / memTotalMb) * 100) : 0,
    diskUsedGb: round1(diskUsedGb),
    diskTotalGb: round1(diskTotalGb),
    diskPercent: diskTotalGb > 0 ? round1((diskUsedGb / diskTotalGb) * 100) : 0,
    load1: kv['load1'] ?? 0,
    uptimeSec: kv['uptime'] ?? 0,
  };
}

function round1(n: number): number { return Math.round(n * 10) / 10; }

export function storeMetric(db: DatabaseSync, serverId: string, p: MetricPoint): void {
  db.prepare(
    `INSERT INTO metrics (server_id, ts, cpu, mem_used_mb, mem_total_mb, mem_percent, disk_used_gb, disk_total_gb, disk_percent, load1, uptime_sec)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    serverId, p.ts, p.cpuPercent, p.memUsedMb, p.memTotalMb, p.memPercent,
    p.diskUsedGb, p.diskTotalGb, p.diskPercent, p.load1, p.uptimeSec
  );
}

export function recentMetrics(db: DatabaseSync, serverId: string, sinceMs?: number, limit = 200): MetricPoint[] {
  const since = sinceMs ?? 0;
  const rows = db.prepare(
    `SELECT ts, cpu, mem_used_mb, mem_total_mb, mem_percent, disk_used_gb, disk_total_gb, disk_percent, load1, uptime_sec
     FROM metrics WHERE server_id = ? AND ts >= ? ORDER BY ts DESC LIMIT ?`
  ).all(serverId, since, limit) as Array<Record<string, number>>;
  return rows.map((r) => ({
    ts: r['ts'],
    cpuPercent: r['cpu'] ?? 0,
    memUsedMb: r['mem_used_mb'] ?? 0,
    memTotalMb: r['mem_total_mb'] ?? 0,
    memPercent: r['mem_percent'] ?? 0,
    diskUsedGb: r['disk_used_gb'] ?? 0,
    diskTotalGb: r['disk_total_gb'] ?? 0,
    diskPercent: r['disk_percent'] ?? 0,
    load1: r['load1'] ?? 0,
    uptimeSec: r['uptime_sec'] ?? 0,
  })).reverse();
}

interface AlertRuleRow {
  id: string;
  server_id: string | null;
  metric: string;
  op: string;
  threshold: number;
  severity: string;
  channel: string | null;
  enabled: number;
}

const METRIC_FIELDS: Record<string, keyof MetricPoint> = {
  cpuPercent: 'cpuPercent',
  memPercent: 'memPercent',
  diskPercent: 'diskPercent',
  load1: 'load1',
  memUsedMb: 'memUsedMb',
  diskUsedGb: 'diskUsedGb',
  uptimeSec: 'uptimeSec',
};

export async function evaluateAlerts(db: DatabaseSync, serverId: string, point: MetricPoint): Promise<void> {
  const rules = db.prepare(
    `SELECT id, server_id, metric, op, threshold, severity, channel, enabled FROM alert_rules WHERE enabled = 1 AND (server_id IS NULL OR server_id = ?)`
  ).all(serverId) as unknown as AlertRuleRow[];

  for (const rule of rules) {
    const field = METRIC_FIELDS[rule.metric];
    if (!field) continue;
    const value = point[field];
    if (typeof value !== 'number') continue;
    const triggered =
      rule.op === 'gt' ? value > rule.threshold :
      rule.op === 'lt' ? value < rule.threshold :
      value === rule.threshold;
    if (!triggered) continue;

    const message = `[${rule.severity}] server ${serverId}: ${rule.metric}=${value} ${rule.op} ${rule.threshold}`;
    let notified = false;
    if (rule.channel) {
      notified = await sendNotification(rule.channel, {
        severity: rule.severity, message, serverId, metric: rule.metric, value, ts: nowIso(),
      });
    }
    db.prepare(
      `INSERT INTO alert_events (id, rule_id, server_id, metric, value, ts, message, notified) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(generateId(), rule.id, serverId, rule.metric, value, nowIso(), message, notified ? 1 : 0);
  }
}
