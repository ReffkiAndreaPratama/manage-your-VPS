import { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Server, ServerInput, AuthType } from '@fleetpanel/shared';
import { api } from '../api';

export default function Dashboard({ canOperate }: { canOperate: boolean }) {
  const [servers, setServers] = useState<Server[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const navigate = useNavigate();

  const load = useCallback(async () => {
    try { const r = await api<{ servers: Server[] }>('/api/servers'); setServers(r.servers); }
    catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function test(id: string) {
    try { await api(`/api/servers/${id}/test`, { method: 'POST' }); await load(); } catch (e) { setError((e as Error).message); }
  }

  return (
    <div>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>Server</h1>
        {canOperate && <button onClick={() => setAdding((v) => !v)}>{adding ? 'Tutup' : '+ Tambah server'}</button>}
      </div>
      {error && <div className="error">{error}</div>}

      {adding && canOperate && <AddServer onAdded={() => { setAdding(false); void load(); }} />}

      {servers.length === 0 ? (
        <div className="card muted">Belum ada server. {canOperate ? 'Tambah server pertama.' : 'Minta admin menambahkan server.'}</div>
      ) : (
        <div className="grid">
          {servers.map((s) => (
            <div className="card" key={s.id}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <strong>{s.name}</strong>
                <span className={`badge ${s.status}`}>{s.status}</span>
              </div>
              <div className="muted">{s.username}@{s.host}:{s.port}</div>
              <div className="muted">{s.group ? `grp: ${s.group} · ` : ''}{s.tags.map((t) => `#${t}`).join(' ')}</div>
              <div className="row" style={{ marginTop: 10 }}>
                <button onClick={() => navigate(`/servers/${s.id}`)}>Buka</button>
                {canOperate && <button className="secondary" onClick={() => void test(s.id)}>Test SSH</button>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function AddServer({ onAdded }: { onAdded: () => void }) {
  const [form, setForm] = useState<ServerInput>({ name: '', host: '', port: 22, username: '', authType: 'key' as AuthType, secret: '', passphrase: '', tags: [], group: '' });
  const [tags, setTags] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      await api('/api/servers', { method: 'POST', body: JSON.stringify({ ...form, tags: tags.split(',').map((t) => t.trim()).filter(Boolean) }) });
      onAdded();
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="card">
      <h2>Tambah server</h2>
      <form className="form" onSubmit={submit}>
        <div className="row">
          <div style={{ flex: 1 }}><label>Nama</label><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></div>
          <div style={{ flex: 1 }}><label>Grup</label><input value={form.group ?? ''} onChange={(e) => setForm({ ...form, group: e.target.value })} /></div>
        </div>
        <div className="row">
          <div style={{ flex: 2 }}><label>Host / IP</label><input value={form.host} onChange={(e) => setForm({ ...form, host: e.target.value })} required /></div>
          <div style={{ width: 90 }}><label>Port</label><input type="number" value={form.port ?? 22} onChange={(e) => setForm({ ...form, port: Number(e.target.value) })} /></div>
        </div>
        <div className="row">
          <div style={{ flex: 1 }}><label>Username SSH</label><input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required /></div>
          <div style={{ flex: 1 }}>
            <label>Auth</label>
            <select value={form.authType} onChange={(e) => setForm({ ...form, authType: e.target.value as AuthType })}>
              <option value="key">SSH key</option><option value="password">Password</option><option value="agent">SSH agent</option>
            </select>
          </div>
        </div>
        {form.authType === 'key' && (
          <div><label>Private key (PEM)</label><textarea rows={4} value={form.secret ?? ''} onChange={(e) => setForm({ ...form, secret: e.target.value })} placeholder="-----BEGIN OPENSSH PRIVATE KEY-----" /></div>
        )}
        {form.authType === 'key' && (
          <div><label>Passphrase key (opsional)</label><input value={form.passphrase ?? ''} onChange={(e) => setForm({ ...form, passphrase: e.target.value })} /></div>
        )}
        {form.authType === 'password' && (
          <div><label>Password SSH</label><input type="password" value={form.secret ?? ''} onChange={(e) => setForm({ ...form, secret: e.target.value })} /></div>
        )}
        <div><label>Tags (pisah koma)</label><input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="web, prod" /></div>
        {error && <div className="error">{error}</div>}
        <button type="submit" disabled={busy}>{busy ? '...' : 'Simpan server'}</button>
      </form>
    </div>
  );
}
