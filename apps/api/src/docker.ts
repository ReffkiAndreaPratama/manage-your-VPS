import type { ContainerAction, ContainerInfo } from '@fleetpanel/shared';
import { runCommand } from './ssh';
import type { SshCreds } from './ssh';
import { isSafeContainerId } from './shell';

const CONTAINER_ACTIONS: ContainerAction[] = ['start', 'stop', 'restart', 'pause', 'unpause', 'remove'];

export function isContainerAction(a: string): a is ContainerAction {
  return (CONTAINER_ACTIONS as string[]).includes(a);
}

interface DockerPsJson {
  ID?: string;
  Id?: string;
  Names?: string;
  Name?: string;
  Image?: string;
  Status?: string;
  State?: string;
  Ports?: string;
}

export async function listContainers(creds: SshCreds): Promise<ContainerInfo[]> {
  const result = await runCommand(creds, `docker ps -a --format '{{json .}}' 2>&1 || true`, { timeoutMs: 20000 });
  const containers: ContainerInfo[] = [];
  for (const line of result.stdout.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      const j = JSON.parse(trimmed) as DockerPsJson;
      containers.push({
        id: (j.ID ?? j.Id ?? '').slice(0, 12),
        name: j.Names ?? j.Name ?? '',
        image: j.Image ?? '',
        status: j.Status ?? '',
        state: j.State ?? '',
        ports: j.Ports ?? '',
      });
    } catch { /* skip malformed */ }
  }
  return containers;
}

export async function containerAction(creds: SshCreds, id: string, action: ContainerAction): Promise<{ ok: boolean; output: string }> {
  if (!isSafeContainerId(id)) throw new Error('invalid container id');
  if (!isContainerAction(action)) throw new Error('invalid container action');
  const cmd = action === 'remove' ? `docker rm -f ${id}` : `docker ${action} ${id}`;
  const result = await runCommand(creds, cmd, { timeoutMs: 30000 });
  const output = `${result.stdout}\n${result.stderr}`.trim();
  return { ok: result.code === 0, output };
}

export async function containerLogs(creds: SshCreds, id: string, tail = 200): Promise<string> {
  if (!isSafeContainerId(id)) throw new Error('invalid container id');
  const n = Math.max(1, Math.min(10000, Math.floor(tail)));
  const result = await runCommand(creds, `docker logs --tail ${n} ${id} 2>&1 || true`, { timeoutMs: 20000 });
  return `${result.stdout}\n${result.stderr}`.trim();
}
