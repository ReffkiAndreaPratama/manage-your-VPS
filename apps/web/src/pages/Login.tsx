import { useState } from 'react';
import type { User } from '@fleetpanel/shared';
import { api, ApiError } from '../api';

export default function Login({ onLoggedIn }: { onLoggedIn: (u: User, token?: string) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      if (mode === 'login') {
        const r = await api<{ user: User; token?: string }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password, totp: totp || undefined }) });
        onLoggedIn(r.user, r.token);
      } else {
        const r = await api<{ user: User; token?: string }>('/api/auth/register', { method: 'POST', body: JSON.stringify({ email, name, password }) });
        onLoggedIn(r.user, r.token);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'gagal');
    } finally { setBusy(false); }
  }

  return (
    <div className="app" style={{ maxWidth: 380, marginTop: 60 }}>
      <div className="card">
        <h1>FleetPanel</h1>
        <p className="muted">{mode === 'login' ? 'Masuk ke panel pengelolaan server.' : 'Buat akun admin pertama (first-run).'}</p>
        <form className="form" onSubmit={submit}>
          {mode === 'register' && (
            <div><label>Nama</label><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Admin" /></div>
          )}
          <div><label>Email</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@example.com" required /></div>
          <div><label>Password</label><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="min. 8 karakter" required minLength={8} /></div>
          {mode === 'login' && <div><label>Kode 2FA (jika aktif)</label><input inputMode="numeric" value={totp} onChange={(e) => setTotp(e.target.value)} placeholder="6-digit" /></div>}
          {error && <div className="error">{error}</div>}
          <button type="submit" disabled={busy}>{busy ? '...' : mode === 'login' ? 'Masuk' : 'Buat admin'}</button>
        </form>
        <p className="muted" style={{ marginTop: 12 }}>
          {mode === 'login'
            ? <>Belum punya akun? <a href="#" onClick={(e) => { e.preventDefault(); setMode('register'); }}>Buat admin pertama</a></>
            : <>Sudah punya akun? <a href="#" onClick={(e) => { e.preventDefault(); setMode('login'); }}>Masuk</a></>}
        </p>
      </div>
    </div>
  );
}
