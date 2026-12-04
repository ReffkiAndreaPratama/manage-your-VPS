import { Client } from 'ssh2';
import type { ConnectConfig } from 'ssh2';
import type { CommandResult } from '@fleetpanel/shared';

export interface SshCreds {
  host: string;
  port: number;
  username: string;
  privateKey?: string | null;
  passphrase?: string | null;
  password?: string | null;
  readyTimeoutMs?: number;
}

export function toConnectConfig(creds: SshCreds): ConnectConfig {
  const config: ConnectConfig = {
    host: creds.host,
    port: creds.port,
    username: creds.username,
    readyTimeout: creds.readyTimeoutMs ?? 15000,
    keepaliveInterval: 10000,
  };
  if (creds.privateKey) {
    config.privateKey = creds.privateKey;
    if (creds.passphrase) config.passphrase = creds.passphrase;
  } else if (creds.password) {
    config.password = creds.password;
  } else if (process.env.SSH_AUTH_SOCK) {
    config.agent = process.env.SSH_AUTH_SOCK;
  }
  return config;
}

export function connect(creds: SshCreds): Promise<Client> {
  return new Promise((resolve, reject) => {
    const client = new Client();
    let settled = false;
    client.once('ready', () => {
      settled = true;
      resolve(client);
    });
    client.once('error', (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
    try {
      client.connect(toConnectConfig(creds));
    } catch (err) {
      reject(err as Error);
    }
  });
}

const DEFAULT_TIMEOUT_MS = 30000;
const DEFAULT_MAX_OUTPUT = 1024 * 1024; // 1 MiB per stream

export async function runCommand(
  creds: SshCreds,
  command: string,
  opts: { timeoutMs?: number; maxOutput?: number } = {}
): Promise<CommandResult> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxOutput = opts.maxOutput ?? DEFAULT_MAX_OUTPUT;
  const client = await connect(creds);
  try {
    return await new Promise<CommandResult>((resolve, reject) => {
      let stdout = '';
      let stderr = '';
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        try { client.end(); } catch { /* noop */ }
        reject(new Error(`Command timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      client.exec(command, (err, stream) => {
        if (err) {
          clearTimeout(timer);
          done = true;
          reject(err);
          return;
        }
        stream.on('data', (chunk: Buffer) => {
          if (stdout.length < maxOutput) stdout += chunk.toString('utf8');
        });
        stream.stderr.on('data', (chunk: Buffer) => {
          if (stderr.length < maxOutput) stderr += chunk.toString('utf8');
        });
        stream.on('close', (code: number | null) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve({
            code: typeof code === 'number' ? code : null,
            stdout: stdout.slice(0, maxOutput),
            stderr: stderr.slice(0, maxOutput),
          });
        });
        stream.on('error', (e: Error) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          reject(e);
        });
      });
    });
  } finally {
    try { client.end(); } catch { /* noop */ }
  }
}

export interface StreamHandle {
  stop: () => void;
  done: Promise<number | null>;
}

/** Stream output of a long-running command (e.g. tail -f, journalctl -f). */
export async function streamCommand(
  creds: SshCreds,
  command: string,
  onData: (chunk: string, stream: 'stdout' | 'stderr') => void
): Promise<StreamHandle> {
  const client = await connect(creds);
  let stopped = false;
  let resolveDone!: (code: number | null) => void;
  const done = new Promise<number | null>((res) => { resolveDone = res; });

  await new Promise<void>((resolve, reject) => {
    client.exec(command, (err, stream) => {
      if (err) { reject(err); return; }
      stream.on('data', (chunk: Buffer) => { if (!stopped) onData(chunk.toString('utf8'), 'stdout'); });
      stream.stderr.on('data', (chunk: Buffer) => { if (!stopped) onData(chunk.toString('utf8'), 'stderr'); });
      stream.on('close', (code: number | null) => {
        resolveDone(typeof code === 'number' ? code : null);
        try { client.end(); } catch { /* noop */ }
      });
      resolve();
    });
  });

  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      try { client.end(); } catch { /* noop */ }
      resolveDone(null);
    },
    done,
  };
}

/** Open an interactive shell for a web terminal. Caller pipes data both ways. */
export async function openShell(
  creds: SshCreds,
  onData: (data: string) => void,
  onClose: () => void,
  cols = 80,
  rows = 24
): Promise<{ write: (data: string) => void; resize: (cols: number, rows: number) => void; close: () => void }> {
  const client = await connect(creds);
  const shell = await new Promise<import('ssh2').ClientChannel>((resolve, reject) => {
    client.shell({ term: 'xterm-256color', cols, rows }, (err, stream) => {
      if (err) reject(err);
      else resolve(stream);
    });
  });
  shell.on('data', (chunk: Buffer) => onData(chunk.toString('utf8')));
  shell.stderr.on('data', (chunk: Buffer) => onData(chunk.toString('utf8')));
  shell.on('close', () => { try { client.end(); } catch { /* noop */ } onClose(); });
  return {
    write: (data: string) => { try { shell.write(data); } catch { /* noop */ } },
    resize: (c, r) => { try { shell.setWindow(r, c, 0, 0); } catch { /* noop */ } },
    close: () => { try { shell.end(); } catch { /* noop */ } try { client.end(); } catch { /* noop */ } },
  };
}
