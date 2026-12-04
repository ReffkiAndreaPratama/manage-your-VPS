import { useEffect, useRef, useState } from 'react';
import { wsUrl } from '../api';

// Minimal web terminal over the FleetPanel WebSocket. Not full xterm.js,
// but streams shell output and forwards keystrokes. (See docs for xterm integration.)
export default function Terminal({ id }: { id: string }) {
  const [output, setOutput] = useState('');
  const [input, setInput] = useState('');
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const outRef = useRef<HTMLPreElement | null>(null);

  useEffect(() => {
    const ws = new WebSocket(wsUrl(`/api/servers/${id}/terminal?cols=100&rows=30`));
    wsRef.current = ws;
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data as string) as { type: string; data?: string; message?: string };
        if (msg.type === 'output' && msg.data) setOutput((o) => (o + msg.data).slice(-100000));
        else if (msg.type === 'ready') setReady(true);
        else if (msg.type === 'error') setError(msg.message ?? 'error');
      } catch { /* noop */ }
    };
    ws.onerror = () => setError('websocket error');
    ws.onclose = () => setReady(false);
    return () => { try { ws.close(); } catch { /* noop */ } };
  }, [id]);

  useEffect(() => { if (outRef.current) outRef.current.scrollTop = outRef.current.scrollHeight; }, [output]);

  function send() {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ type: 'input', data: input + '\n' }));
    setInput('');
  }

  return (
    <div className="card">
      <p className="muted">Terminal interaktif via SSH (WebSocket). {ready ? 'tersambung' : 'menghubungkan...'}</p>
      {error && <div className="error">{error}</div>}
      <pre className="terminal" ref={outRef}>{output}</pre>
      <div className="row terminal-input">
        <input placeholder="ketik perintah..." value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') send(); }} />
        <button onClick={send} disabled={!ready}>Kirim</button>
      </div>
    </div>
  );
}
