import { useEffect, useRef, useState } from 'react';
import { sha256Hex, TASK_TAGS, TASK_STATUSES, STATUS_LABELS, Todo, TaskTag, TaskStatus } from './common';

interface Draft {
  title: string;
  text: string;
  tag: TaskTag;
  assignees: Set<string>;
}

const emptyDraft = (): Draft => ({ title: '', text: '', tag: 'OTHER', assignees: new Set() });

export default function TasksAdmin({ token }: { token: string }) {
  const [todos, setTodos] = useState<Todo[]>([]);
  const [people, setPeople] = useState<string[]>([]);
  const [status, setStatus] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Draft>(emptyDraft());
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [mode, setMode] = useState<'manual' | 'ai'>('manual');
  const [newDraft, setNewDraft] = useState<Draft>(emptyDraft());
  const [boardTitle, setBoardTitle] = useState('');
  const [boardNote, setBoardNote] = useState('');
  const [boardFile, setBoardFile] = useState<File | null>(null);
  const [boardUploading, setBoardUploading] = useState(false);
  const boardFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch('/api/todos').then(r => r.json()).then(setTodos).catch(() => setStatus('could not load tasks'));
    fetch('/api/people').then(r => r.json()).then(setPeople).catch(() => {});
  }, []);

  const act = async (url: string, body: object, doneMsg: string): Promise<boolean> => {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      let data: any = {};
      try {
        data = await res.json();
      } catch {
        data = { error: `server returned HTTP ${res.status}` };
      }
      if (!res.ok) {
        setStatus(`${doneMsg} failed: ${data.error}`);
        return false;
      }
      const list = await fetch('/api/todos').then(r => r.json());
      setTodos(list);
      setStatus('');
      return true;
    } catch (err) {
      setStatus(`${doneMsg} failed: ${err instanceof Error ? err.message : 'no connection to server'}`);
      return false;
    }
  };

  const addTodo = async () => {
    if (!newDraft.text.trim()) {
      setStatus('write the task first');
      return;
    }
    const ok = await act('/api/todos', {
      token,
      title: newDraft.title.trim(),
      text: newDraft.text.trim(),
      tag: newDraft.tag,
      assignees: [...newDraft.assignees]
    }, 'create');
    if (ok) setNewDraft(emptyDraft());
  };

  const saveEdit = async () => {
    if (!editingId) return;
    if (!editDraft.text.trim()) {
      setStatus('write the task first');
      return;
    }
    const ok = await act('/api/todos/update', {
      token,
      id: editingId,
      title: editDraft.title.trim(),
      text: editDraft.text.trim(),
      tag: editDraft.tag,
      assignees: [...editDraft.assignees]
    }, 'save');
    if (ok) setEditingId(null);
  };

  const changeStatus = (todo: Todo, s: TaskStatus) => act('/api/todos/status', { token, id: todo.id, status: s }, 'status change');
  const removeTodo = async () => {
    if (!deletingId) return;
    const ok = await act('/api/todos/delete', { token, id: deletingId }, 'delete');
    if (ok) setDeletingId(null);
  };

  const startEdit = (todo: Todo) => {
    setEditingId(todo.id);
    setEditDraft({ title: todo.title, text: todo.text, tag: todo.tag, assignees: new Set(todo.assignees) });
  };

  const toggleIn = (set: Set<string>, value: string, update: (s: Set<string>) => void) => {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    update(next);
  };

  const assigneeChips = (draft: Draft, update: (s: Set<string>) => void) =>
    people.length > 0 && (
      <div className="chips">
        {people.map(p => (
          <button
            key={p}
            className={draft.assignees.has(p) ? 'chip chip-on' : 'chip'}
            onClick={() => toggleIn(draft.assignees, p, update)}
          >
            {p}
          </button>
        ))}
      </div>
    );

  const tagSelect = (tag: TaskTag, onChange: (t: TaskTag) => void) => (
    <label>
      Tag:
      <select value={tag} onChange={e => onChange(e.target.value as TaskTag)}>
        {TASK_TAGS.map(t => <option key={t} value={t}>{t}</option>)}
      </select>
    </label>
  );

  const uploadBoard = async () => {
    if (boardUploading) return;
    if (!boardFile) {
      setStatus('choose an audio file first');
      return;
    }
    const timestamp = new Date().toISOString();
    const name = boardTitle.trim() || 'Task note';
    const hash = await sha256Hex(`${name}|OTHER|${timestamp}|${boardNote}|other|`);
    const form = new FormData();
    form.append('file', boardFile, `${name}.mp3`);
    form.append('name', name);
    form.append('category', 'OTHER');
    form.append('timestamp', timestamp);
    form.append('token', token);
    form.append('note', boardNote);
    form.append('type', 'other');
    form.append('metaHash', hash);
    form.append('forBoard', '1');
    setBoardUploading(true);
    setStatus('uploading...');
    try {
      const res = await fetch('/api/upload', { method: 'POST', body: form });
      let data: any = {};
      try {
        data = await res.json();
      } catch {
        data = { error: `server returned HTTP ${res.status}` };
      }
      if (!res.ok) {
        setStatus(`upload failed: ${data.error}`);
      } else {
        setStatus('uploaded - tasks will appear here once it is processed');
        setBoardTitle('');
        setBoardNote('');
        setBoardFile(null);
        if (boardFileRef.current) boardFileRef.current.value = '';
      }
    } catch (err) {
      setStatus(`upload failed: ${err instanceof Error ? err.message : 'no connection to server'}`);
    }
    setBoardUploading(false);
  };

  const renderStatusSwitch = (todo: Todo) => (
    <div className="status-switch">
      {TASK_STATUSES.map(s => (
        <button
          key={s}
          className={todo.status === s ? 'status-on' : ''}
          onClick={() => changeStatus(todo, s)}
        >
          {STATUS_LABELS[s]}
        </button>
      ))}
    </div>
  );

  const renderTodo = (todo: Todo) => (
    <div key={todo.id} className={todo.status === 'FINISHED' ? 'todo-card todo-done' : 'todo-card'}>
      {editingId === todo.id ? (
        <>
          <label>
            Title:
            <input type="text" value={editDraft.title} onChange={e => setEditDraft({ ...editDraft, title: e.target.value })} />
          </label>
          <label>
            Text:
            <textarea value={editDraft.text} onChange={e => setEditDraft({ ...editDraft, text: e.target.value })} />
          </label>
          {tagSelect(editDraft.tag, t => setEditDraft({ ...editDraft, tag: t }))}
          {assigneeChips(editDraft, s => setEditDraft({ ...editDraft, assignees: s }))}
          <div className="todo-actions">
            <button onClick={saveEdit}>Save</button>
            <button onClick={() => setEditingId(null)}>Cancel</button>
          </div>
        </>
      ) : (
        <>
          <div className="todo-text">{todo.title || todo.text}</div>
          {todo.title && <div className="todo-desc">{todo.text}</div>}
          <div className="todo-meta">
            <span className="tag-chip">{todo.tag}</span>
            {todo.assignees.length > 0 && <span>for: {todo.assignees.join(', ')}</span>}
            {todo.doers.length > 0 && <span>on it: {todo.doers.join(', ')}</span>}
            {todo.source === 'ai' && <span className="muted">from recording: {todo.recording}</span>}
            {todo.status === 'FINISHED' && todo.doneBy && <span className="muted">done by {todo.doneBy}</span>}
          </div>
          {renderStatusSwitch(todo)}
          <div className="todo-actions">
            <button onClick={() => startEdit(todo)}>Edit</button>
            <button className="danger" onClick={() => setDeletingId(todo.id)}>x</button>
          </div>
        </>
      )}
    </div>
  );

  const open = todos.filter(t => t.status !== 'FINISHED');
  const finished = todos.filter(t => t.status === 'FINISHED');

  return (
    <div>
      <h2>Tasks</h2>
      {todos.length === 0 && <p className="muted">no tasks yet</p>}
      {open.length > 0 && <section className="todo-list">{open.map(renderTodo)}</section>}
      {finished.length > 0 && (
        <>
          <h3>Finished</h3>
          <section className="todo-list">{finished.map(renderTodo)}</section>
        </>
      )}
      <section className="todo-new">
        <div className="status-switch">
          <button className={mode === 'manual' ? 'status-on' : ''} onClick={() => setMode('manual')}>Write</button>
          <button className={mode === 'ai' ? 'status-on' : ''} onClick={() => setMode('ai')}>From a recording</button>
        </div>
        {mode === 'manual' ? (
          <>
            <label>
              Title:
              <input type="text" value={newDraft.title} onChange={e => setNewDraft({ ...newDraft, title: e.target.value })} placeholder="short summary" />
            </label>
            <label>
              Text:
              <textarea value={newDraft.text} onChange={e => setNewDraft({ ...newDraft, text: e.target.value })} placeholder="what needs to be done?" />
            </label>
            {tagSelect(newDraft.tag, t => setNewDraft({ ...newDraft, tag: t }))}
            {assigneeChips(newDraft, s => setNewDraft({ ...newDraft, assignees: s }))}
            <button onClick={addTodo}>Add task</button>
          </>
        ) : (
          <>
            <label>
              Audio file:
              <input ref={boardFileRef} type="file" accept="audio/*,video/mp4,.mp4" onChange={e => setBoardFile(e.target.files?.[0] || null)} />
            </label>
            <label>
              Title:
              <input type="text" value={boardTitle} onChange={e => setBoardTitle(e.target.value)} placeholder="optional" />
            </label>
            <label>
              Note for the AI:
              <textarea value={boardNote} onChange={e => setBoardNote(e.target.value)} placeholder="optional - spoken context for this note" />
            </label>
            <button onClick={uploadBoard} disabled={boardUploading}>Upload task note</button>
          </>
        )}
      </section>
      {deletingId && (
        <div className="modal-backdrop" onClick={() => setDeletingId(null)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <p>Delete this task? This cannot be undone.</p>
            <button className="danger" onClick={removeTodo}>Delete</button>
            <button onClick={() => setDeletingId(null)}>Cancel</button>
          </div>
        </div>
      )}
      <p id="status">{status}</p>
    </div>
  );
}
