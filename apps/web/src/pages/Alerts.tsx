import { useEffect, useState, useCallback } from 'react';
import type { AlertRule, AlertEvent, AlertOp } from '@fleetpanel/shared';
import { api } from '../api';

export default function Alerts({ canOperate }: { canOperate: boolean }) {
  const [rules, setRules] = useState<AlertRule[]>([]);
  const [events, setEvents] = useState<AlertEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ serverId: '', metric: 'cpuPercent', op: 'gt' as AlertOp, threshold: 90, severity: 'warning', channel: '' });

  const load = useCallback(async () => {
    try {
      const [r, e] = await Promise.all([
        api<{ rules: AlertRule[] }>('/api/alerts/rules'),
        api<{ events: AlertEvent[] }>('/api/alerts/events?limit=100'),
      ]);
      setRules(r.rules); setEvents(e.events);
    } catch (err) { setError((err as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault(); setError(null);
    try { await api('/api/alerts/rules', { method: 'POST', body: JSON.stringify({ ...form, serverId: form.serverId || null }) }); await load(); }
    catch (err) { setError((err as Error).message); }
  }
  async function del(id: string) {
    try { await api(`/api/alerts/rules/${id}`, { method: 'DELETE' }); await load(); } catch (err) { setError((err as Error).message); }
  }

  return (
    <div>
      <h1>Alert</h1>
      {error && <div className="error">{error}</div>}
      <div className="card">
        <h2>Rule</h2>
        <table><thead><tr><th>Server</th><th>Metric</th><th>Op</th><th>Ambang</th><th>Severity</th><th>Channel</th>{canOperate && <th></th>}</tr></thead>
          <tbody>{rules.map((r) => (
            <tr key={r.id}><td>{r.serverId ?? 'semua'}</td><td>{r.metric}</td><td>{r.op}</td><td>{r.threshold}</td><td>{r.severity}</td><td className="muted">{r.channel ?? '-'}</td>
              {canOperate && <td><button className="danger" onClick={() => void del(r.id)}>hapus</button></td>}</tr>))}</tbody></table>
        {rules.length === 0 && <p className="muted">Belum ada rule.</p>}
      </div>
      {canOperate && (
        <div className="card">
          <h2>Tambah rule</h2>
          <form className="form" onSubmit={create}>
            <div className="row">
              <div><label>Metric</label>
                <select value={form.metric} onChange={(e) => setForm({ ...form, metric: e.target.value })}>
                  <option value="cpuPercent">cpuPercent</option><option value="memPercent">memPercent</option><option value="diskPercent">diskPercent</option><option value="load1">load1</option>
                </select></div>
              <div style={{ width: 80 }}><label>Op</label>
                <select value={form.op} onChange={(e) => setForm({ ...form, op: e.target.value as AlertOp })}><option value="gt">&gt;</option><option value="lt">&lt;</option><option value="eq">=</option></select></div>
              <div style={{ width: 110 }}><label>Ambang</label><input type="number" value={form.threshold} onChange={(e) => setForm({ ...form, threshold: Number(e.target.value) })} /></div>
            </div>
            <div><label>Channel (webhook URL / 'console')</label><input value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })} placeholder="https://..." /></div>
            <button type="submit">Simpan</button>
          </form>
        </div>
      )}
      <div className="card">
        <h2>Event</h2>
        <table><thead><tr><th>Waktu</th><th>Server</th><th>Metric</th><th>Value</th><th>Pesan</th></tr></thead>
          <tbody>{events.map((e) => (<tr key={e.id}><td className="muted">{e.ts}</td><td>{e.serverId ?? '-'}</td><td>{e.metric}</td><td>{e.value}</td><td>{e.message}</td></tr>))}</tbody></table>
        {events.length === 0 && <p className="muted">Belum ada event.</p>}
      </div>
    </div>
  );
}
