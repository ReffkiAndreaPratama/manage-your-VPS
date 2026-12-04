// Shared types between FleetPanel API and web frontend.

export type Role = 'admin' | 'operator' | 'viewer';
export const ROLES: Role[] = ['admin', 'operator', 'viewer'];

export type AuthType = 'key' | 'password' | 'agent';

export type ServerStatus = 'unknown' | 'online' | 'offline' | 'error';

export interface Server {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  tags: string[];
  group: string | null;
  status: ServerStatus;
  lastSeen: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ServerInput {
  name: string;
  host: string;
  port?: number;
  username: string;
  authType?: AuthType;
  /** Private key (PEM) or password. Encrypted at rest; never returned by the API. */
  secret?: string;
  /** Optional passphrase for an encrypted private key. */
  passphrase?: string;
  tags?: string[];
  group?: string;
}

export interface ServerUpdate {
  name?: string;
  host?: string;
  port?: number;
  username?: string;
  authType?: AuthType;
  secret?: string;
  passphrase?: string;
  tags?: string[];
  group?: string;
  status?: ServerStatus;
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  createdAt: string;
}

export interface UserInput {
  email: string;
  name: string;
  password: string;
  role?: Role;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface MetricPoint {
  ts: number; // unix epoch ms
  cpuPercent: number;
  memUsedMb: number;
  memTotalMb: number;
  memPercent: number;
  diskUsedGb: number;
  diskTotalGb: number;
  diskPercent: number;
  load1: number;
  uptimeSec: number;
}

export interface CommandResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

export type ServiceAction = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export interface ServiceInfo {
  name: string;
  load: string;
  active: string;
  sub: string;
  description: string;
}

export interface ContainerInfo {
  id: string;
  name: string;
  image: string;
  status: string;
  state: string;
  ports: string;
}

export type ContainerAction = 'start' | 'stop' | 'restart' | 'pause' | 'unpause' | 'remove';

export interface AuditEntry {
  id: string;
  ts: string;
  userId: string | null;
  userEmail: string | null;
  action: string;
  target: string | null;
  detail: string | null;
  ip: string | null;
}

export type AlertOp = 'gt' | 'lt' | 'eq';

export interface AlertRule {
  id: string;
  serverId: string | null;
  metric: string; // e.g. cpuPercent, memPercent, diskPercent, load1
  op: AlertOp;
  threshold: number;
  severity: string;
  channel: string | null; // e.g. webhook URL
  enabled: boolean;
  createdAt: string;
}

export interface AlertEvent {
  id: string;
  ruleId: string | null;
  serverId: string | null;
  metric: string;
  value: number;
  ts: string;
  message: string;
  notified: boolean;
}

export interface BackupJob {
  id: string;
  serverId: string;
  name: string;
  sourcePath: string;
  destPath: string;
  schedule: string | null; // cron expression (scaffold)
  enabled: boolean;
  lastRunAt: string | null;
  lastStatus: string | null;
  createdAt: string;
}

export interface Deployment {
  id: string;
  serverId: string;
  name: string;
  repoUrl: string | null;
  branch: string;
  targetPath: string;
  serviceName: string | null;
  lastRunAt: string | null;
  lastStatus: string | null;
  createdAt: string;
}

export type WsMessage =
  | { type: 'output'; data: string }
  | { type: 'exit'; code: number | null }
  | { type: 'error'; message: string }
  | { type: 'ready' }
  | { type: 'metric'; serverId: string; point: MetricPoint };
