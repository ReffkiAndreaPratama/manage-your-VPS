import { useEffect, useState } from 'react';
import type { AuditEntry } from '@fleetpanel/shared';
import { api } from '../api';

export default function Audit() {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ entries: AuditEntry[] }>('/api/audit?limit=200').then((r) => setEntries(r.entries)).catch((e) => setError((e as Error).message));
  }, []);

  return (
    <div>
      <h1>Audit log</h1>
      {error && <div className="error">{error}</div>}
      <div className="card">
        <table><thead><tr><th>Waktu</th><th>User</th><th>Aksi</th><th>Target</th><th>Detail</th><th>IP</th></tr></thead>
          <tbody>{entries.map((e) => (
            <tr key={e.id}>
              <td className="muted">{e.ts}</td><td>{e.userEmail ?? '-'}</td><td>{e.action}</td>
              <td className="muted">{e.target ?? '-'}</td><td className="muted">{e.detail ?? '-'}</td><td className="muted">{e.ip ?? '-'}</td>
            </tr>))}</tbody></table>
        {entries.length === 0 && <p className="muted">Belum ada entri.</p>}
      </div>
    </div>
  );
}
