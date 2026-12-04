import type { DatabaseSync } from 'node:sqlite';
import type { AuthType, Server, ServerStatus } from '@fleetpanel/shared';
import { decryptNullable } from './crypto';
import type { SshCreds } from './ssh';

export interface ServerRow {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  auth_type: string;
  secret_enc: string | null;
  passphrase_enc: string | null;
  tags: string;
  grp: string | null;
  status: string;
  last_seen: string | null;
  created_at: string;
  updated_at: string;
}

export function rowToServer(r: ServerRow): Server {
  let tags: string[] = [];
  try { tags = JSON.parse(r.tags) as string[]; } catch { tags = []; }
  return {
    id: r.id,
    name: r.name,
    host: r.host,
    port: r.port,
    username: r.username,
    authType: r.auth_type as AuthType,
    tags,
    group: r.grp,
    status: r.status as ServerStatus,
    lastSeen: r.last_seen,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function listServers(db: DatabaseSync): Server[] {
  const rows = db.prepare(`SELECT * FROM servers ORDER BY name ASC`).all() as unknown as ServerRow[];
  return rows.map(rowToServer);
}

export function getServerRow(db: DatabaseSync, id: string): ServerRow | null {
  const row = db.prepare(`SELECT * FROM servers WHERE id = ?`).get(id) as unknown as ServerRow | undefined;
  return row ?? null;
}

export function getServer(db: DatabaseSync, id: string): Server | null {
  const row = getServerRow(db, id);
  return row ? rowToServer(row) : null;
}

export function credsForRow(row: ServerRow): SshCreds {
  const secret = decryptNullable(row.secret_enc);
  const passphrase = decryptNullable(row.passphrase_enc);
  const creds: SshCreds = {
    host: row.host,
    port: row.port,
    username: row.username,
  };
  const auth = row.auth_type as AuthType;
  if (auth === 'key') {
    creds.privateKey = secret;
    creds.passphrase = passphrase;
  } else if (auth === 'password') {
    creds.password = secret;
  } else {
    // agent: rely on SSH_AUTH_SOCK
  }
  return creds;
}

export function setServerStatus(db: DatabaseSync, id: string, status: ServerStatus, lastSeen?: string): void {
  if (lastSeen !== undefined) {
    db.prepare(`UPDATE servers SET status = ?, last_seen = ?, updated_at = ? WHERE id = ?`)
      .run(status, lastSeen, new Date().toISOString(), id);
  } else {
    db.prepare(`UPDATE servers SET status = ?, updated_at = ? WHERE id = ?`)
      .run(status, new Date().toISOString(), id);
  }
}
