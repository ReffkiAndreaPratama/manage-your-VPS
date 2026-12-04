import { runCommand, streamCommand } from './ssh';
import type { SshCreds, StreamHandle } from './ssh';
import { shellQuote } from './shell';

export type LogSource =
  | { kind: 'journalctl'; unit?: string }
  | { kind: 'file'; path: string }
  | { kind: 'docker'; container: string };

export async function readLog(creds: SshCreds, source: LogSource, lines = 200): Promise<string> {
  const n = Math.max(1, Math.min(10000, Math.floor(lines)));
  let cmd: string;
  switch (source.kind) {
    case 'journalctl':
      cmd = source.unit
        ? `journalctl -u ${shellQuote(source.unit)} -n ${n} --no-pager 2>&1 || true`
        : `journalctl -n ${n} --no-pager 2>&1 || true`;
      break;
    case 'file':
      cmd = `tail -n ${n} ${shellQuote(source.path)} 2>&1 || true`;
      break;
    case 'docker':
      cmd = `docker logs --tail ${n} ${shellQuote(source.container)} 2>&1 || true`;
      break;
  }
  const result = await runCommand(creds, cmd, { timeoutMs: 20000 });
  return `${result.stdout}\n${result.stderr}`.trimEnd();
}

export async function streamLog(
  creds: SshCreds,
  source: LogSource,
  onData: (chunk: string) => void
): Promise<StreamHandle> {
  let cmd: string;
  switch (source.kind) {
    case 'journalctl':
      cmd = source.unit
        ? `journalctl -u ${shellQuote(source.unit)} -n 0 -f --no-pager 2>&1`
        : `journalctl -n 0 -f --no-pager 2>&1`;
      break;
    case 'file':
      cmd = `tail -n 0 -F ${shellQuote(source.path)} 2>&1`;
      break;
    case 'docker':
      cmd = `docker logs -f ${shellQuote(source.container)} 2>&1`;
      break;
  }
  return streamCommand(creds, cmd, (chunk) => onData(chunk));
}
