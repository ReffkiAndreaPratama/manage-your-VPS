import { useEffect, useState, useCallback } from 'react';
import { Link, Route, Routes, useNavigate } from 'react-router-dom';
import type { User } from '@fleetpanel/shared';
import { api, setToken } from './api';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import ServerDetail from './pages/ServerDetail';
import Users from './pages/Users';
import Audit from './pages/Audit';
import Alerts from './pages/Alerts';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  const refresh = useCallback(async () => {
    try {
      const r = await api<{ user: User }>('/api/auth/me');
      setUser(r.user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  async function logout() {
    try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* noop */ }
    setToken(null);
    setUser(null);
    navigate('/');
  }

  if (loading) return <div className="app muted">Memuat...</div>;
  if (!user) return <Login onLoggedIn={(u, token) => { if (token) setToken(token); setUser(u); }} />;

  const isAdmin = user.role === 'admin';
  const canOperate = user.role === 'admin' || user.role === 'operator';

  return (
    <div>
      <nav className="nav">
        <span className="brand">FleetPanel</span>
        <Link to="/">Server</Link>
        <Link to="/alerts">Alert</Link>
        {isAdmin && <Link to="/users">User</Link>}
        {isAdmin && <Link to="/audit">Audit</Link>}
        <span className="muted" style={{ marginLeft: 'auto' }}>{user.email} · {user.role}</span>
        <button className="secondary" onClick={() => void logout()}>Keluar</button>
      </nav>
      <div className="app">
        <Routes>
          <Route path="/" element={<Dashboard canOperate={canOperate} />} />
          <Route path="/servers/:id" element={<ServerDetail canOperate={canOperate} isAdmin={isAdmin} />} />
          <Route path="/users" element={<Users isAdmin={isAdmin} />} />
          <Route path="/audit" element={<Audit />} />
          <Route path="/alerts" element={<Alerts canOperate={canOperate} />} />
        </Routes>
      </div>
    </div>
  );
}
