import { Fragment, useEffect, useState } from 'react';
import { Recording, ENTRY_TYPES } from './common';
import TasksAdmin from './TasksAdmin';

const CATEGORIES = ['ALL', 'CAD', 'CODE', 'OTHER'];

type AiStatus = { id: string; name: string; state: string; pct?: number; message?: string };

const AI_LABELS: Record<string, string> = {
  queued: 'waiting in queue',
  extracting: 'extracting tasks',
  done: 'done',
  failed: 'failed'
};

export default function Panel() {
  const [tab, setTab] = useState<'recordings' | 'tasks'>('recordings');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [unlocked, setUnlocked] = useState(false);
  const [status, setStatus] = useState('');
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [people, setPeople] = useState<string[]>([]);
  const [newPerson, setNewPerson] = useState('');
  const [guidanceDraft, setGuidanceDraft] = useState('');
  const [aiStatus, setAiStatus] = useState<AiStatus[]>([]);

  useEffect(() => {
    if (unlocked) {
      fetch('/api/people')
        .then(r => r.json())
        .then(setPeople)
        .catch(() => {});
      fetch('/api/guidance')
        .then(r => r.json())
        .then(d => setGuidanceDraft(d.guidance || ''))
        .catch(() => {});
    }
  }, [unlocked]);

  useEffect(() => {
    if (!unlocked) return;
    let alive = true;
    const poll = () =>
      fetch(`/api/ai/status?token=${token}`)
        .then(r => r.json())
        .then(d => { if (alive) setAiStatus(d); })
        .catch(() => {});
    poll();
    const t = setInterval(poll, 3000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [unlocked, token]);

  const filtered = categoryFilter === 'ALL' ? recordings : recordings.filter(r => r.category === categoryFilter);

  const unlock = async () => {
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password })
      });
      let data: any = {};
      try {
        data = await res.json();
      } catch {
        data = { error: `server returned HTTP ${res.status}` };
      }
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
    } catch (err) {
      setStatus(`unlock failed: ${err instanceof Error ? err.message : 'no connection to server'}`);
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

  const toggleDetail = (r: Recording) => {
    if (detailId === r.id) {
      setDetailId(null);
    } else {
      setDetailId(r.id);
      setNoteDraft(r.note || '');
    }
  };

  const saveNote = async (id: string) => {
    try {
      const res = await fetch('/api/note', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, id, note: noteDraft })
      });
      const data = await res.json();
      if (!res.ok) {
        setStatus(`save failed: ${data.error}`);
        return;
      }
      setRecordings(prev => prev.map(r => (r.id === id ? { ...r, note: noteDraft } : r)));
      setStatus('note saved');
    } catch {
      setStatus('save failed: network error');
    }
  };

  const addPerson = async () => {
    const name = newPerson.trim();
    if (!name) return;
    try {
      const res = await fetch('/api/people', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, name })
      });
      const data = await res.json();
      if (!res.ok) {
        setStatus(`add failed: ${data.error}`);
        return;
      }
      setPeople(data.people);
      setNewPerson('');
      setStatus(`registered ${name}`);
    } catch {
      setStatus('add failed: network error');
    }
  };

  const removePerson = async (name: string) => {
    try {
      const res = await fetch('/api/people', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, name })
      });
      if (!res.ok) {
        setStatus('remove failed');
        return;
      }
      setPeople(prev => prev.filter(p => p !== name));
      setStatus(`removed ${name}`);
    } catch {
      setStatus('remove failed: network error');
    }
  };

  const saveGuidance = async () => {
    try {
      const res = await fetch('/api/guidance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, guidance: guidanceDraft })
      });
      const data = await res.json();
      if (!res.ok) {
        setStatus(`save failed: ${data.error}`);
        return;
      }
      setStatus('instructions saved');
    } catch {
      setStatus('save failed: network error');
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
          <div className="status-switch">
            <button className={tab === 'recordings' ? 'status-on' : ''} onClick={() => setTab('recordings')}>Recordings</button>
            <button className={tab === 'tasks' ? 'status-on' : ''} onClick={() => setTab('tasks')}>Tasks</button>
          </div>
          {tab === 'tasks' && <TasksAdmin token={token} />}
          {tab === 'recordings' && (
          <>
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
          <section className="team">
            <strong>Team:</strong>
            {people.map(p => (
              <span key={p} className="chip chip-on">
                {p}
                <button onClick={() => removePerson(p)}>x</button>
              </span>
            ))}
            {people.length === 0 && <span className="muted">nobody registered yet</span>}
            <input
              type="text"
              placeholder="new member name"
              value={newPerson}
              onChange={e => setNewPerson(e.target.value)}
            />
            <button onClick={addPerson}>Register</button>
          </section>
          <section className="guidance-edit">
            <strong>Instructions for members:</strong>
            <textarea
              value={guidanceDraft}
              onChange={e => setGuidanceDraft(e.target.value)}
              placeholder="how should the team structure their notes so they have value later?"
            />
            <button onClick={saveGuidance}>Save instructions</button>
          </section>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th></th><th>Name</th><th>Category</th><th>Type</th><th>People</th><th>Timestamp</th><th>Size</th><th></th></tr>
              </thead>              <tbody>
                {filtered.map(r => (
                  <Fragment key={r.id}>
                    <tr onClick={() => toggleDetail(r)} className="row-click">
                      <td onClick={e => e.stopPropagation()}><input type="checkbox" checked={selected.has(r.id)} onChange={() => toggle(r.id)} /></td>
                      <td>{r.name}</td>
                      <td>{r.category}</td>
                      <td>{r.type}</td>
                      <td>{(r.people || []).join(', ') || '-'}</td>
                      <td>{new Date(r.timestamp).toLocaleString()}</td>
                      <td>{Math.round(r.size / 1024)} KB</td>
                      <td onClick={e => e.stopPropagation()}>
                        {r.filename && (
                          <a href={`/files/${encodeURIComponent(r.filename)}?token=${token}`} download={`${r.name}.mp3`}>
                            download
                          </a>
                        )}
                      </td>
                    </tr>
                    {detailId === r.id && (
                      <tr className="detail-row">
                        <td colSpan={8}>
                          <div className="detail">
                            <div className="detail-photos">
                              {(r.photos || []).map(p => (
                                <a key={p} href={`/files/${encodeURIComponent(p)}?token=${token}`} target="_blank" rel="noreferrer">
                                  <img src={`/files/${encodeURIComponent(p)}?token=${token}`} alt={p} />
                                </a>
                              ))}
                              {(r.photos || []).length === 0 && <span className="muted">no photos in this batch</span>}
                            </div>
                            <textarea
                              value={noteDraft}
                              onChange={e => setNoteDraft(e.target.value)}
                              placeholder="note for this recording"
                            />
                            <button onClick={() => saveNote(r.id)}>Save note</button>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          {aiStatus.length > 0 && (
            <section className="ai-status">
              <strong>AI processing:</strong>
              {aiStatus.map(s => (
                <div key={s.id} className="ai-row">
                  <span className="ai-name">{s.name}</span>
                  {s.state === 'transcribing' ? (
                    <>
                      <span className="ai-bar"><span className="ai-bar-fill" style={{ width: `${s.pct || 0}%` }} /></span>
                      <span className="ai-pct">{s.pct || 0}%</span>
                    </>
                  ) : (
                    <span className={s.state === 'failed' ? 'ai-state ai-failed' : 'ai-state'}>
                      {AI_LABELS[s.state] || s.state}
                    </span>
                  )}
                  {s.message && <span className="ai-message">{s.message}</span>}
                </div>
              ))}
            </section>
          )}
          </>
          )}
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
