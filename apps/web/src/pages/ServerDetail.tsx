import { useEffect, useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import type { Server, ServiceInfo, ContainerInfo, MetricPoint, ServiceAction, ContainerAction } from '@fleetpanel/shared';
import { api } from '../api';
import Terminal from '../components/Terminal';

type Tab = 'overview' | 'services' | 'logs' | 'docker' | 'exec' | 'metrics' | 'terminal';

export default function ServerDetail({ canOperate, isAdmin }: { canOperate: boolean; isAdmin: boolean }) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [server, setServer] = useState<Server | null>(null);
  const [tab, setTab] = useState<Tab>('overview');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    try { const r = await api<{ server: Server }>(`/api/servers/${id}`); setServer(r.server); }
    catch (e) { setError((e as Error).message); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  async function test() {
    if (!id) return;
    try { await api(`/api/servers/${id}/test`, { method: 'POST' }); await load(); } catch (e) { setError((e as Error).message); }
  }
  async function remove() {
    if (!id) return;
    if (!confirm('Hapus server ini?')) return;
    try { await api(`/api/servers/${id}`, { method: 'DELETE' }); navigate('/'); } catch (e) { setError((e as Error).message); }
  }

  if (!server) return <div className="muted">{error ?? 'Memuat...'}</div>;

  const tabs: { key: Tab; label: string }[] = [
    { key: 'overview', label: 'Overview' },
    { key: 'services', label: 'Service' },
    { key: 'logs', label: 'Log' },
    { key: 'docker', label: 'Docker' },
    { key: 'exec', label: 'Exec' },
    { key: 'metrics', label: 'Metric' },
    { key: 'terminal', label: 'Terminal' },
  ];

  return (
    <div>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h1>{server.name}</h1>
          <div className="muted">{server.username}@{server.host}:{server.port} · <span className={`badge ${server.status}`}>{server.status}</span></div>
        </div>
        <div className="row">
          {canOperate && <button className="secondary" onClick={() => void test()}>Test SSH</button>}
          {isAdmin && <button className="danger" onClick={() => void remove()}>Hapus</button>}
          <button className="secondary" onClick={() => navigate('/')}>Kembali</button>
        </div>
      </div>
      {error && <div className="error">{error}</div>}

      <div className="tabs">
        {tabs.map((t) => <button key={t.key} className={tab === t.key ? 'active' : ''} onClick={() => setTab(t.key)}>{t.label}</button>)}
      </div>

      {tab === 'overview' && <Overview server={server} />}
      {tab === 'services' && <Services id={server.id} canOperate={canOperate} />}
      {tab === 'logs' && <Logs id={server.id} />}
      {tab === 'docker' && <Docker id={server.id} canOperate={canOperate} />}
      {tab === 'exec' && <Exec id={server.id} canOperate={canOperate} />}
      {tab === 'metrics' && <Metrics id={server.id} canOperate={canOperate} />}
      {tab === 'terminal' && <Terminal id={server.id} />}
    </div>
  );
}

function Overview({ server }: { server: Server }) {
  return (
    <div className="card">
      <table><tbody>
        <tr><th>ID</th><td className="muted">{server.id}</td></tr>
        <tr><th>Host</th><td>{server.host}</td></tr>
        <tr><th>Port</th><td>{server.port}</td></tr>
        <tr><th>Username</th><td>{server.username}</td></tr>
        <tr><th>Auth</th><td>{server.authType}</td></tr>
        <tr><th>Grup</th><td>{server.group ?? '-'}</td></tr>
        <tr><th>Tags</th><td>{server.tags.length ? server.tags.map((t) => `#${t}`).join(' ') : '-'}</td></tr>
        <tr><th>Terakhir online</th><td>{server.lastSeen ?? '-'}</td></tr>
      </tbody></table>
    </div>
  );
}

function Services({ id, canOperate }: { id: string; canOperate: boolean }) {
  const [services, setServices] = useState<ServiceInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { const r = await api<{ services: ServiceInfo[] }>(`/api/servers/${id}/services`); setServices(r.services); }
    catch (e) { setError((e as Error).message); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  async function act(name: string, action: ServiceAction) {
    try { await api(`/api/servers/${id}/services/${encodeURIComponent(name)}/action`, { method: 'POST', body: JSON.stringify({ action }) }); await load(); }
    catch (e) { setError((e as Error).message); }
  }

  return (
    <div className="card">
      {error && <div className="error">{error}</div>}
      <div className="row" style={{ marginBottom: 8 }}><button className="secondary" onClick={() => void load()}>Refresh</button></div>
      <table><thead><tr><th>Service</th><th>Active</th><th>Sub</th><th>Deskripsi</th>{canOperate && <th>Aksi</th>}</tr></thead>
        <tbody>{services.map((s) => (
          <tr key={s.name}>
            <td>{s.name}</td><td>{s.active}</td><td>{s.sub}</td><td className="muted">{s.description}</td>
            {canOperate && <td><div className="row">
              <button onClick={() => void act(s.name, 'start')}>start</button>
              <button className="secondary" onClick={() => void act(s.name, 'restart')}>restart</button>
              <button className="danger" onClick={() => void act(s.name, 'stop')}>stop</button>
            </div></td>}
          </tr>))}</tbody></table>
      {services.length === 0 && <p className="muted">Tidak ada service (atau systemd tidak tersedia).</p>}
    </div>
  );
}

function Docker({ id, canOperate }: { id: string; canOperate: boolean }) {
  const [containers, setContainers] = useState<ContainerInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { const r = await api<{ containers: ContainerInfo[] }>(`/api/servers/${id}/docker/containers`); setContainers(r.containers); }
    catch (e) { setError((e as Error).message); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  async function act(cid: string, action: ContainerAction) {
    try { await api(`/api/servers/${id}/docker/containers/${encodeURIComponent(cid)}/action`, { method: 'POST', body: JSON.stringify({ action }) }); await load(); }
    catch (e) { setError((e as Error).message); }
  }

  return (
    <div className="card">
      {error && <div className="error">{error}</div>}
      <div className="row" style={{ marginBottom: 8 }}><button className="secondary" onClick={() => void load()}>Refresh</button></div>
      <table><thead><tr><th>Name</th><th>Image</th><th>Status</th>{canOperate && <th>Aksi</th>}</tr></thead>
        <tbody>{containers.map((c) => (
          <tr key={c.id}>
            <td>{c.name}</td><td className="muted">{c.image}</td><td>{c.status}</td>
            {canOperate && <td><div className="row">
              <button onClick={() => void act(c.id, 'start')}>start</button>
              <button className="secondary" onClick={() => void act(c.id, 'restart')}>restart</button>
              <button className="danger" onClick={() => void act(c.id, 'stop')}>stop</button>
            </div></td>}
          </tr>))}</tbody></table>
      {containers.length === 0 && <p className="muted">Tidak ada container (atau Docker tidak tersedia).</p>}
    </div>
  );
}

function Logs({ id }: { id: string }) {
  const [unit, setUnit] = useState('');
  const [kind, setKind] = useState<'journalctl' | 'file' | 'docker'>('journalctl');
  const [path, setPath] = useState('/var/log/syslog');
  const [container, setContainer] = useState('');
  const [lines, setLines] = useState(200);
  const [output, setOutput] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setError(null);
    const q = new URLSearchParams({ kind, lines: String(lines) });
    if (kind === 'journalctl' && unit) q.set('unit', unit);
    if (kind === 'file') q.set('path', path);
    if (kind === 'docker') q.set('container', container);
    try { const r = await api<{ logs: string }>(`/api/servers/${id}/logs?${q.toString()}`); setOutput(r.logs); }
    catch (e) { setError((e as Error).message); }
  }

  return (
    <div className="card">
      <div className="row" style={{ marginBottom: 8 }}>
        <select value={kind} onChange={(e) => setKind(e.target.value as 'journalctl' | 'file' | 'docker')} style={{ width: 'auto' }}>
          <option value="journalctl">journalctl</option><option value="file">file</option><option value="docker">docker</option>
        </select>
        {kind === 'journalctl' && <input placeholder="unit (opsional)" value={unit} onChange={(e) => setUnit(e.target.value)} style={{ width: 180 }} />}
        {kind === 'file' && <input placeholder="/var/log/syslog" value={path} onChange={(e) => setPath(e.target.value)} style={{ width: 220 }} />}
        {kind === 'docker' && <input placeholder="container" value={container} onChange={(e) => setContainer(e.target.value)} style={{ width: 180 }} />}
        <input type="number" value={lines} onChange={(e) => setLines(Number(e.target.value))} style={{ width: 90 }} />
        <button onClick={() => void load()}>Ambil log</button>
      </div>
      {error && <div className="error">{error}</div>}
      <pre>{output}</pre>
    </div>
  );
}

function Exec({ id, canOperate }: { id: string; canOperate: boolean }) {
  const [command, setCommand] = useState('');
  const [output, setOutput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    if (!command.trim()) return;
    setBusy(true); setError(null);
    try {
      const r = await api<{ result: { code: number | null; stdout: string; stderr: string } }>(`/api/servers/${id}/exec`, { method: 'POST', body: JSON.stringify({ command }) });
      setOutput(`$ ${command}\n(exit ${r.result.code})\n${r.result.stdout}\n${r.result.stderr}`);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="card">
      <p className="muted">Jalankan perintah shell di server (dicatat di audit log).</p>
      <div className="row" style={{ marginBottom: 8 }}>
        <input placeholder="mis. uptime && free -m" value={command} onChange={(e) => setCommand(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && canOperate) void run(); }} />
        <button disabled={!canOperate || busy} onClick={() => void run()}>{busy ? '...' : 'Jalankan'}</button>
      </div>
      {error && <div className="error">{error}</div>}
      <pre>{output}</pre>
    </div>
  );
}

function Metrics({ id, canOperate }: { id: string; canOperate: boolean }) {
  const [metrics, setMetrics] = useState<MetricPoint[]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { const r = await api<{ metrics: MetricPoint[] }>(`/api/servers/${id}/metrics?limit=50`); setMetrics(r.metrics); }
    catch (e) { setError((e as Error).message); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  async function collect() {
    try { await api(`/api/servers/${id}/metrics/collect`, { method: 'POST' }); await load(); } catch (e) { setError((e as Error).message); }
  }

  const latest = metrics[metrics.length - 1];
  return (
    <div className="card">
      {error && <div className="error">{error}</div>}
      <div className="row" style={{ marginBottom: 8 }}>
        {canOperate && <button onClick={() => void collect()}>Kumpulkan sekarang</button>}
        <button className="secondary" onClick={() => void load()}>Refresh</button>
      </div>
      {latest && (
        <div className="grid" style={{ marginBottom: 12 }}>
          <div className="card"><div className="muted">CPU</div><div className="kpi">{latest.cpuPercent}%</div></div>
          <div className="card"><div className="muted">Memory</div><div className="kpi">{latest.memPercent}%</div><div className="muted">{latest.memUsedMb}/{latest.memTotalMb} MB</div></div>
          <div className="card"><div className="muted">Disk</div><div className="kpi">{latest.diskPercent}%</div><div className="muted">{latest.diskUsedGb}/{latest.diskTotalGb} GB</div></div>
          <div className="card"><div className="muted">Load (1m)</div><div className="kpi">{latest.load1}</div></div>
        </div>
      )}
      <table><thead><tr><th>Waktu</th><th>CPU%</th><th>Mem%</th><th>Disk%</th><th>Load1</th></tr></thead>
        <tbody>{[...metrics].reverse().map((m) => (
          <tr key={m.ts}><td className="muted">{new Date(m.ts).toLocaleString()}</td><td>{m.cpuPercent}</td><td>{m.memPercent}</td><td>{m.diskPercent}</td><td>{m.load1}</td></tr>))}</tbody></table>
      {metrics.length === 0 && <p className="muted">Belum ada metric.</p>}
    </div>
  );
}
