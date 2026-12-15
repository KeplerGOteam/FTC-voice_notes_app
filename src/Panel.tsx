import { useState } from 'react';
import { Recording } from './common';

const CATEGORIES = ['ALL', 'CAD', 'CODE', 'OTHER'];

export default function Panel() {
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [unlocked, setUnlocked] = useState(false);
  const [status, setStatus] = useState('');
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const filtered = categoryFilter === 'ALL' ? recordings : recordings.filter(r => r.category === categoryFilter);

  const unlock = async () => {
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password })
      });
      const data = await res.json();
      if (!res.ok) {
        setStatus(`unlock failed: ${data.error}`);
        return;
      }
      const token = data.token;
      const res2 = await fetch(`/api/recordings?token=${token}`);
      const list: Recording[] = await res2.json();
      setToken(token);
      setRecordings(list);
      setSelected(new Set());
      setUnlocked(true);
      setStatus(`${list.length} recordings loaded`);
    } catch {
      setStatus('unlock failed: network error');
    }
  };

  const toggle = (id: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSelected(e.target.checked ? new Set(filtered.map(r => r.id)) : new Set());
  };

  const downloadSelected = () => {
    const files = filtered.filter(r => selected.has(r.id));
    if (files.length === 0) {
      setStatus('nothing selected');
      return;
    }
    files.forEach((r, i) => {
      setTimeout(() => {
        const a = document.createElement('a');
        a.href = `/files/${encodeURIComponent(r.filename)}?token=${token}`;
        a.download = `${r.name}.mp3`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }, i * 500);
    });
    setStatus(`downloading ${files.length} file(s)...`);
  };

  const deleteSelected = async () => {
    try {
      const res = await fetch('/api/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, ids: [...selected] })
      });
      const data = await res.json();
      if (!res.ok) {
        setStatus(`delete failed: ${data.error}`);
        return;
      }
      setRecordings(prev => prev.filter(r => !selected.has(r.id)));
      setSelected(new Set());
      setConfirmingDelete(false);
      setStatus(`deleted ${data.deleted} recording(s)`);
    } catch {
      setStatus('delete failed: network error');
    }
  };

  return (
    <main>
      <h1>Admin Panel</h1>
      {!unlocked && (
        <section>
          <label>
            Password:
            <input type="password" value={password} onChange={e => setPassword(e.target.value)} />
          </label>
          <button onClick={unlock}>Unlock</button>
        </section>
      )}
      {unlocked && (
        <div>
          <label>
            Filter:
            <select value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}>
              {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={selected.size === filtered.length && filtered.length > 0}
              onChange={toggleAll}
            />
            Select all
          </label>
          <button onClick={downloadSelected}>Download selected</button>
          <button onClick={() => setConfirmingDelete(true)} disabled={selected.size === 0}>
            Delete selected ({selected.size})
          </button>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th></th><th>Name</th><th>Category</th><th>Timestamp</th><th>Size</th><th></th></tr>
              </thead>
              <tbody>
                {filtered.map(r => (
                  <tr key={r.id}>
                    <td><input type="checkbox" checked={selected.has(r.id)} onChange={() => toggle(r.id)} /></td>
                    <td>{r.name}</td>
                    <td>{r.category}</td>
                    <td>{new Date(r.timestamp).toLocaleString()}</td>
                    <td>{Math.round(r.size / 1024)} KB</td>
                    <td>
                      <a href={`/files/${encodeURIComponent(r.filename)}?token=${token}`} download={`${r.name}.mp3`}>
                        download
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {confirmingDelete && (
        <div className="modal-backdrop" onClick={() => setConfirmingDelete(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <p>
              Delete {selected.size} selected recording{selected.size > 1 ? 's' : ''}?
              This permanently removes the file(s) from the server.
            </p>
            <button className="danger" onClick={deleteSelected}>Delete</button>
            <button onClick={() => setConfirmingDelete(false)}>Cancel</button>
          </div>
        </div>
      )}
      <p id="status">{status}</p>
    </main>
  );
}
