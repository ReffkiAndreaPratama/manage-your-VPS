import { useEffect, useState, useCallback } from 'react';
import type { User, Role } from '@fleetpanel/shared';
import { api } from '../api';

export default function Users({ isAdmin }: { isAdmin: boolean }) {
  const [users, setUsers] = useState<User[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ email: '', name: '', password: '', role: 'viewer' as Role });

  const load = useCallback(async () => {
    try { const r = await api<{ users: User[] }>('/api/users'); setUsers(r.users); } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault(); setError(null);
    try { await api('/api/users', { method: 'POST', body: JSON.stringify(form) }); setForm({ email: '', name: '', password: '', role: 'viewer' }); await load(); }
    catch (err) { setError((err as Error).message); }
  }

  return (
    <div>
      <h1>User</h1>
      {error && <div className="error">{error}</div>}
      <div className="card">
        <table><thead><tr><th>Nama</th><th>Email</th><th>Role</th><th>Dibuat</th></tr></thead>
          <tbody>{users.map((u) => (<tr key={u.id}><td>{u.name}</td><td>{u.email}</td><td>{u.role}</td><td className="muted">{u.createdAt}</td></tr>))}</tbody></table>
      </div>
      {isAdmin && (
        <div className="card">
          <h2>Tambah user</h2>
          <form className="form" onSubmit={create}>
            <div><label>Nama</label><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div><label>Email</label><input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></div>
            <div><label>Password</label><input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength={8} /></div>
            <div><label>Role</label>
              <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
                <option value="viewer">viewer</option><option value="operator">operator</option><option value="admin">admin</option>
              </select></div>
            <button type="submit">Buat</button>
          </form>
        </div>
      )}
    </div>
  );
}
