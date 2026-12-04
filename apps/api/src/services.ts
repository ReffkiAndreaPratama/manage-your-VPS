import type { ServiceAction, ServiceInfo } from '@fleetpanel/shared';
import { runCommand } from './ssh';
import type { SshCreds } from './ssh';
import { isSafeServiceName } from './shell';

const SERVICE_ACTIONS: ServiceAction[] = ['start', 'stop', 'restart', 'reload', 'enable', 'disable'];

export function isServiceAction(a: string): a is ServiceAction {
  return (SERVICE_ACTIONS as string[]).includes(a);
}

export async function listServices(creds: SshCreds): Promise<ServiceInfo[]> {
  const result = await runCommand(
    creds,
    `systemctl list-units --type=service --all --no-legend --no-pager --plain 2>/dev/null || true`,
    { timeoutMs: 20000 }
  );
  const services: ServiceInfo[] = [];
  for (const rawLine of result.stdout.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    // UNIT LOAD ACTIVE SUB DESCRIPTION...
    const parts = line.split(/\s+/);
    if (parts.length < 4) continue;
    const [name, load, active, sub, ...desc] = parts;
    services.push({
      name,
      load,
      active,
      sub,
      description: desc.join(' '),
    });
  }
  return services;
}

export async function serviceAction(creds: SshCreds, name: string, action: ServiceAction): Promise<{ ok: boolean; output: string }> {
  if (!isSafeServiceName(name)) throw new Error('invalid service name');
  if (!isServiceAction(action)) throw new Error('invalid service action');
  const cmd = `systemctl ${action} ${name}`;
  const result = await runCommand(creds, cmd, { timeoutMs: 30000 });
  const output = `${result.stdout}\n${result.stderr}`.trim();
  return { ok: result.code === 0, output };
}

export async function serviceStatus(creds: SshCreds, name: string): Promise<string> {
  if (!isSafeServiceName(name)) throw new Error('invalid service name');
  const result = await runCommand(creds, `systemctl status ${name} --no-pager -n 20 2>&1 || true`, { timeoutMs: 20000 });
  return `${result.stdout}\n${result.stderr}`.trim();
}
